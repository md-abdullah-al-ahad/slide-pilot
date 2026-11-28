"""Local worker for durable course document extraction."""

import argparse
import time

from app.workspace.library import local_course_library


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="Process available documents, then exit.")
    args = parser.parse_args()
    library = local_course_library()
    library.initialize()
    try:
        while True:
            if not library.process_next():
                if args.once:
                    return
                time.sleep(1)
    except KeyboardInterrupt:
        return


if __name__ == "__main__":
    main()
