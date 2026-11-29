"""
Candidate communication drafting.

Produces a **draft**. It has no send capability, by design.

Delivery is owned entirely by the backend's notifications package
(``RAP_Backend/packages/notifications``), which handles provider dispatch,
per-user preference suppression, idempotency and the delivery audit trail. The
approval flow is::

    AI drafts  ->  recruiter reviews  ->  recruiter approves  ->  backend sends

A human must approve first outreach before anything reaches a candidate. Nothing
in this module can bypass that, because nothing in this module can send.

Templates are deterministic; the LLM only personalises when configured. That
ordering matters: an unconfigured LLM degrades to a correct, professional
template rather than to no draft at all.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from api.contracts import GenerateCommunicationDraftResult
from core.enums import CommunicationChannel
from core.errors import ValidationFailedError
from core.meta import DETERMINISTIC, build_meta
from shared.config import Settings
from shared.exceptions import LLMError
from shared.logger import get_logger

logger = get_logger(__name__)

# SMS must stay within one segment to avoid split delivery and per-part billing.
_SMS_MAX_CHARS = 320


class CommunicationDraftService:
    """Draft recruiter-to-candidate outreach."""

    def __init__(self, llm: Optional[Any] = None) -> None:
        self._llm = llm

    # ------------------------------------------------------------------

    def draft(
        self,
        channel: str,
        context: Dict[str, Any],
    ) -> GenerateCommunicationDraftResult:
        """
        Build a draft for the given channel.

        Raises
        ------
        ValidationFailedError
            The channel is not one the backend supports.
        """
        resolved = CommunicationChannel.coerce(channel)
        if resolved is None:
            raise ValidationFailedError(
                f"Unsupported channel '{channel}'. Expected one of: "
                f"{', '.join(CommunicationChannel.values())}."
            )

        fields = self._extract(context)

        if resolved is CommunicationChannel.SMS:
            body = self._sms_body(fields)
            subject = None
        else:
            body = self._email_body(fields)
            subject = self._email_subject(fields)

        model = DETERMINISTIC

        # Personalisation is an enhancement, never a dependency. If the model is
        # unavailable or fails, the recruiter still gets a usable draft.
        if self._llm is not None or Settings.llm_configured():
            personalised = self._personalise(resolved, body, fields)
            if personalised:
                body = personalised
                model = Settings.MODEL_NAME

        logger.info(
            "communication draft generated",
            extra={
                "channel": resolved.value,
                "model": model,
                "body_chars": len(body),
            },
        )

        return GenerateCommunicationDraftResult(
            subject=subject,
            body=body,
            meta=build_meta(model),
        )

    # ------------------------------------------------------------------
    # Context
    # ------------------------------------------------------------------

    @staticmethod
    def _extract(context: Dict[str, Any]) -> Dict[str, str]:
        """
        Pull known keys out of the free-form context.

        The backend sends ``Record<string, unknown>``, so nothing is guaranteed.
        Every field falls back to a neutral placeholder rather than an invented
        specific: "the role" is honest when the title is absent, whereas a
        plausible made-up job title in a real candidate email is not.
        """

        def pick(*keys: str, default: str = "") -> str:
            for key in keys:
                value = context.get(key)
                if value not in (None, ""):
                    return str(value)
            return default

        return {
            "candidate_name": pick(
                "candidateName", "candidate_name", "fullName", default="there"
            ),
            "job_title": pick(
                "jobTitle", "job_title", "requirementTitle", "title",
                default="the role",
            ),
            "company": pick("company", "clientName", "companyName", default=""),
            "recruiter_name": pick(
                "recruiterName", "recruiter_name", "senderName", default=""
            ),
            "location": pick("location", default=""),
            "purpose": pick("purpose", "messageType", default="initial_outreach"),
        }

    # ------------------------------------------------------------------
    # Templates
    # ------------------------------------------------------------------

    @staticmethod
    def _email_subject(fields: Dict[str, str]) -> str:
        title = fields["job_title"]
        company = fields["company"]
        return f"{title} opportunity at {company}" if company else f"{title} opportunity"

    @staticmethod
    def _email_body(fields: Dict[str, str]) -> str:
        company_phrase = f" with {fields['company']}" if fields["company"] else ""
        location_phrase = (
            f" The role is based in {fields['location']}."
            if fields["location"]
            else ""
        )
        signoff = (
            f"Best regards,\n{fields['recruiter_name']}"
            if fields["recruiter_name"]
            else "Best regards"
        )

        lines: List[str] = [
            f"Hi {fields['candidate_name']},",
            "",
            (
                f"I came across your profile and wanted to reach out about a "
                f"{fields['job_title']} opportunity{company_phrase}."
                f"{location_phrase}"
            ),
            "",
            (
                "Based on your background, this looked like it could be a "
                "relevant fit. If you are open to hearing more, I would be glad "
                "to share the full details."
            ),
            "",
            "Would you be available for a short call this week?",
            "",
            signoff,
        ]
        return "\n".join(lines)

    @staticmethod
    def _sms_body(fields: Dict[str, str]) -> str:
        company_phrase = f" at {fields['company']}" if fields["company"] else ""
        recruiter = (
            f" - {fields['recruiter_name']}" if fields["recruiter_name"] else ""
        )

        message = (
            f"Hi {fields['candidate_name']}, I'm reaching out about a "
            f"{fields['job_title']} role{company_phrase}. "
            f"Would you be open to a quick chat?{recruiter}"
        )

        if len(message) > _SMS_MAX_CHARS:
            message = message[: _SMS_MAX_CHARS - 1].rstrip() + "…"
        return message

    # ------------------------------------------------------------------
    # Optional personalisation
    # ------------------------------------------------------------------

    def _personalise(
        self,
        channel: CommunicationChannel,
        base_body: str,
        fields: Dict[str, str],
    ) -> Optional[str]:
        """
        Ask the model to improve the draft's tone.

        Returns ``None`` on any failure, so the caller keeps the template. The
        prompt forbids inventing specifics — a fabricated salary or start date in
        outreach a recruiter forwards unread is a real-world harm.
        """
        try:
            from shared.llm_service import LLMService

            llm = self._llm or LLMService()

            limit = (
                f"Keep it under {_SMS_MAX_CHARS} characters."
                if channel is CommunicationChannel.SMS
                else "Keep it under 150 words."
            )

            prompt = (
                "You are helping a recruiter refine outreach to a candidate.\n\n"
                "Rewrite the message below to read naturally and professionally.\n\n"
                "STRICT RULES:\n"
                "1. Do NOT invent any fact not present in the message — no "
                "salary, no start date, no company details, no claims about the "
                "candidate's background.\n"
                "2. Keep every placeholder value exactly as written.\n"
                "3. Do not add a subject line.\n"
                f"4. {limit}\n"
                "5. Return ONLY the message body.\n\n"
                f"MESSAGE:\n{base_body}\n"
            )

            # Same reasoning as the Copilot: optional polish must never cost
            # the caller a timeout when a good template already exists.
            result = llm.generate(
                prompt,
                operation="communication_draft",
                timeout_seconds=8,
                max_retries=1,
            )
            cleaned = (result or "").strip()

            if not cleaned:
                return None
            if channel is CommunicationChannel.SMS and len(cleaned) > _SMS_MAX_CHARS:
                return None
            return cleaned

        except (LLMError, Exception) as exc:  # noqa: BLE001
            logger.warning(
                "Personalisation unavailable; using deterministic template",
                extra={"error_type": type(exc).__name__},
            )
            return None
