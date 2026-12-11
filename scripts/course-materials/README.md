# Course material scripts

The two DOCX handouts in `docs/` are the delivered materials. These scripts
are retained as authoring aids; they do not reproduce the delivered documents
without the original input files, and generated files require visual review.
Use new output paths so the delivered files stay intact.

- `build_scriptwriting_course.py` requires Python and `python-docx`, an external
  reference DOCX, and the screenshots in `docs/assets/user-manual/`:

  ```sh
  python scripts/course-materials/build_scriptwriting_course.py --reference /path/to/reference.docx --output /path/to/new-handout.docx --work-dir /path/to/work-directory
  ```

  The work directory receives a copy of the reference and audit files; use a
  fresh directory. The script records the reference hash and checks that it did
  not change.

- `update_scriptwriting_course.py` uses Python's standard library. It requires
  the original, pre-update handout and matches three exact paragraphs. It fails
  if any paragraph does not occur exactly once:

  ```sh
  python scripts/course-materials/update_scriptwriting_course.py --input /path/to/original.docx --output /path/to/new-updated-handout.docx
  ```
