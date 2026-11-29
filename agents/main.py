"""
Recruitment Automation Platform

Application Entry Point

Runs the parse-first pipeline on a real job description and real resumes read
from text files. Nothing is built in — there is no sample job or candidate.

    python main.py JOB_DESCRIPTION.txt RESUME.txt [RESUME.txt ...]
"""

import sys
from pathlib import Path

from orchestrator.pipeline import RecruitmentPipeline


def main() -> None:
    """
    Execute the complete Recruitment Automation Pipeline.
    """

    if len(sys.argv) < 3:
        print(__doc__.strip())
        sys.exit(2)

    job_description = Path(sys.argv[1]).read_text(encoding="utf-8")
    resumes = [Path(path).read_text(encoding="utf-8") for path in sys.argv[2:]]

    pipeline = RecruitmentPipeline()

    result = pipeline.run(
        job_description=job_description,
        resume_texts=resumes,
    )

    print("\n")
    print("=" * 80)
    print("RECRUITMENT AUTOMATION PLATFORM")
    print("=" * 80)

    print(result.model_dump_json(indent=4))


if __name__ == "__main__":
    main()
