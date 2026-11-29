"""Local worker for durable course document extraction."""

import argparse
import time

from app.env import load_local_env
from app.final_exam.adapters import LocalOcr, configured_provider
from app.final_exam.service import FinalExamService
from app.workspace.library import local_course_library


def main() -> None:
    load_local_env()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="Process available documents, then exit.")
    args = parser.parse_args()
    library = local_course_library()
    library.initialize()
    exams = FinalExamService(library)
    exams.initialize()
    ocr, provider = LocalOcr(), configured_provider()
    try:
        while True:
            if not library.process_next() and not exams.process_next(ocr, provider):
                if args.once:
                    return
                time.sleep(1)
    except KeyboardInterrupt:
        return


if __name__ == "__main__":
    main()
