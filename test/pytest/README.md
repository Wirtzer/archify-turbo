# Verify Viewer minification with pytest

Use a detached checkout of the unminified baseline and a candidate checkout with their generated templates. For this comparison, the baseline is `d08ea3d`. Install the candidate's pinned Node dependencies and use the same installed Chrome for both arms.

```sh
python3 -m venv /tmp/archify-viewer-pytest
/tmp/archify-viewer-pytest/bin/python -m pip install -r test/pytest/requirements.txt
ARCHIFY_AB_BASELINE=/path/to/unminified/checkout \
ARCHIFY_CHROME=/path/to/chrome \
ARCHIFY_AB_OUTPUT=/path/to/results \
/tmp/archify-viewer-pytest/bin/python -m pytest -q test/pytest/test_viewer_minification.py
```

Pytest runs the native finalizer, checks identical SVG geometry and visual parity in light and dark at desktop and mobile widths, exercises the browser controls and downloads, and compares baked SVG across all presets and both themes. It also runs the existing native regression and golden suites. The official release workflow uses those same native suites and generator freshness gates.

The load test uses five fixtures and eight interleaved pairs per fixture. Each page opens offline in a fresh Chrome context. The JSON report records raw and gzip bytes, first contentful paint, DOMContentLoaded and the Viewer's font and layout readiness. Load timing covers one running browser opening a local artifact. Chrome process startup, hosted network latency and AI generation fall outside this test.

The image gate permits at most two color levels of rounding on 0.1% of pixels. It also verifies that an intentionally changed screenshot fails.
