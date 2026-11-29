"""
Application services for the RAP AI Service.

Each module here backs exactly one endpoint in ``api/routes/ai_endpoints.py``.
They compose the reasoning in ``agents/`` and the deterministic helpers in
``core/`` into the shapes the backend contract expects, and own the decision of
when an LLM is used at all.
"""
