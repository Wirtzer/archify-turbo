"""Offline Viewer parity, release regressions, and an interleaved Chrome A/B."""
from concurrent.futures import ThreadPoolExecutor
import base64
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import xml.etree.ElementTree as ET

from playwright.sync_api import expect, sync_playwright
import pytest

REPO = Path(os.environ.get('ARCHIFY_VIEWER_REPO', Path(__file__).resolve().parents[2])).resolve()
BASE = Path(os.environ.get('ARCHIFY_AB_BASELINE', REPO.parent / 'baseline')).resolve()
EVIDENCE = Path(os.environ.get('ARCHIFY_AB_OUTPUT', REPO.parent / 'viewer-evidence')).resolve()
CHROME = os.environ.get('ARCHIFY_CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
DIAGRAMS = {
    'workflow': 'agent-tool-call.workflow.json',
    'architecture': 'web-app.architecture.json',
    'sequence': 'cache-miss-request.sequence.json',
    'erd': 'orders.erd.json',
    'tree': 'payment-platform.tree.json',
}
PRESETS = ('classic', 'signal-flow', 'blueprint', 'editorial')
READY = 'async () => { await document.fonts.ready; await Archify.layoutStability.whenStable(); }'
GATES = {'validate': 'pass', 'deliver': 'pass', 'check': 'pass', 'browser-check': 'pass'}


def node(*args, cwd=REPO, timeout=90, env=None, ok=True):
    result = subprocess.run(['node', *map(str, args)], cwd=cwd, text=True, capture_output=True,
                            timeout=timeout, env={**os.environ, **(env or {})})
    if ok:
        assert result.returncode == 0, f'{args}\n{result.stdout}\n{result.stderr}'
    return result


def cli(repo, *args, cwd, ok=True):
    return node(repo / 'archify/bin/archify.mjs', *args, cwd=cwd, ok=ok,
                env={'ARCHIFY_UPDATE_CHECK_DISABLED': '1', 'ARCHIFY_CHROME': CHROME})


def save_json(path, payload):
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + '\n')


@pytest.fixture(scope='session')
def pair_root():
    assert (BASE / 'archify/assets/template.html').is_file(), 'Set ARCHIFY_AB_BASELINE to the pinned original checkout.'
    assert Path(CHROME).is_file(), 'Set ARCHIFY_CHROME to the local Chrome or Chromium executable.'
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    return {'original': BASE, 'minified': REPO}


@pytest.fixture(scope='session')
def artifacts(pair_root, tmp_path_factory):
    scratch = tmp_path_factory.mktemp('archify-viewer')
    cases = [(arm, repo, kind, file) for arm, repo in pair_root.items() for kind, file in DIAGRAMS.items()]

    def render(item):
        arm, repo, kind, file = item
        directory = scratch / arm / kind
        directory.mkdir(parents=True)
        shutil.copyfile(BASE / 'archify/examples' / file, directory / 'source.json')
        result = cli(repo, 'finalize', kind, 'source.json', 'diagram.html', '--quality', 'showcase', '--json', cwd=directory)
        receipt = json.loads(result.stdout)
        assert receipt['gates'] == GATES
        assert (directory / 'diagram.html').stat().st_size == receipt['artifact']['bytes']
        return (arm, kind), directory / 'diagram.html'

    with ThreadPoolExecutor(max_workers=2) as pool:
        rendered = dict(pool.map(render, cases))
    save_json(EVIDENCE / 'artifacts.json', {f'{arm}/{kind}': str(path) for (arm, kind), path in rendered.items()})
    return rendered


@pytest.fixture(scope='session')
def browser(pair_root):
    with sync_playwright() as playwright:
        instance = playwright.chromium.launch(executable_path=CHROME, headless=True,
                                                args=['--disable-gpu', '--force-color-profile=srgb'])
        yield instance
        instance.close()


def view(browser, path, *, width=1440, height=900, theme='light', open_ready=True):
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1,
                                  color_scheme=theme, reduced_motion='reduce', offline=True,
                                  accept_downloads=True)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(path.as_uri(), wait_until='load')
    if open_ready:
        page.evaluate(READY)
    return context, page, errors


def screenshot_difference(browser, original, candidate):
    if original == candidate:
        return {'changed': 0, 'max_channel_delta': 0, 'fraction': 0}
    page = browser.new_page()
    try:
        images = [base64.b64encode(data).decode('ascii') for data in (original, candidate)]
        return page.evaluate("""async (images) => {
          const decoded = await Promise.all(images.map(async (data) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + data;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const context = canvas.getContext('2d');
            context.drawImage(image, 0, 0);
            return {width: image.width, height: image.height,
                    data: context.getImageData(0, 0, image.width, image.height).data};
          }));
          const [a, b] = decoded;
          if (a.width !== b.width || a.height !== b.height) throw Error('Screenshot dimensions differ');
          let changed = 0;
          let worst = 0;
          for (let i = 0; i < a.data.length; i += 4) {
            const delta = Math.max(...[0, 1, 2, 3].map(offset => Math.abs(a.data[i+offset]-b.data[i+offset])));
            if (delta) changed++;
            worst = Math.max(worst, delta);
          }
          return {changed, max_channel_delta: worst, fraction: changed / (a.width * a.height)};
        }""", images)
    finally:
        page.close()


def check_visual_parity(browser, images, name):
    difference = screenshot_difference(browser, images['original'], images['minified'])
    if difference['changed']:
        save_json(EVIDENCE / f'{name}-pixels.json', difference)
        for arm, image in images.items():
            (EVIDENCE / f'{name}-{arm}.png').write_bytes(image)
    # Allow imperceptible two-level rounding on a small fraction of antialiased pixels.
    assert difference['max_channel_delta'] <= 2 and difference['fraction'] <= .001, difference


@pytest.mark.parametrize('kind', DIAGRAMS)
@pytest.mark.parametrize('viewport', [(1440, 900), (430, 900)])
@pytest.mark.parametrize('theme', ['light', 'dark'])
def test_viewer_pixels_match(kind, viewport, theme, artifacts, browser):
    images = {}
    geometry = {}
    for arm in ('original', 'minified'):
        context, page, errors = view(browser, artifacts[arm, kind], width=viewport[0], height=viewport[1], theme=theme)
        try:
            svg = page.locator('.diagram-container > svg')
            expect(svg).to_be_visible()
            geometry[arm] = svg.evaluate('''svg => ({
              viewBox: svg.getAttribute('viewBox'),
              elements: Array.from(svg.querySelectorAll('[data-node-id], [data-edge-id], text')).map(el => {
                const box = el.getBBox();
                const style = getComputedStyle(el);
                return [el.getAttribute('data-node-id'), el.getAttribute('data-edge-id'),
                        el.tagName === 'text' ? el.textContent : null,
                        ...[box.x, box.y, box.width, box.height].map(value => Math.round(value * 1000)),
                        style.fill, style.stroke, style.strokeWidth, style.fontSize];
              })
            })''')
            assert not errors
            page.evaluate('async () => { await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); }')
            images[arm] = page.screenshot(animations='disabled', caret='hide')
        finally:
            context.close()
    assert geometry['original'] == geometry['minified']
    check_visual_parity(browser, images, f'html-{kind}-{viewport[0]}-{theme}')


@pytest.mark.parametrize('kind', DIAGRAMS)
def test_viewer_interactions_and_svg_download(kind, artifacts, browser):
    results = {}
    for arm in ('original', 'minified'):
        context, page, errors = view(browser, artifacts[arm, kind])
        try:
            theme = page.locator('#btn-theme')
            initial = theme.get_attribute('aria-pressed')
            theme.click()
            expect(theme).to_have_attribute('aria-pressed', 'false' if initial == 'true' else 'true')
            page.locator('#btn-node-finder').click()
            finder = page.locator('#node-finder-input')
            expect(finder).to_be_visible()
            finder.fill('zzzz-nonexistent-step')
            expect(page.locator('#node-finder-empty')).to_be_visible()
            page.keyboard.press('Escape')
            expect(finder).not_to_be_visible()
            zoom = page.get_by_role('button', name='Zoom in', exact=True).first
            expect(zoom).to_be_visible()
            zoom.click()
            page.evaluate(READY)
            zoom_pixels = page.screenshot(animations='disabled', caret='hide')
            page.locator('#btn-export').click()
            svg_choice = page.locator('#export-menu [data-format="svg"]')
            expect(svg_choice).to_be_visible()
            with page.expect_download(timeout=12_000) as download:
                svg_choice.click()
            saved = Path(download.value.path()).read_text()
            parsed = ET.fromstring(saved)
            assert parsed.tag.endswith('svg') and parsed.get('viewBox')
            assert not errors
            labels = tuple(''.join(element.itertext()) for element in parsed.iter() if element.tag.endswith('}text'))
            assert labels
            results[arm] = (zoom_pixels, parsed.get('viewBox'), labels)
        finally:
            context.close()
    assert results['original'][1:] == results['minified'][1:]
    check_visual_parity(browser, {arm: result[0] for arm, result in results.items()}, f'zoom-{kind}')


@pytest.mark.parametrize('preset', PRESETS)
@pytest.mark.parametrize('theme', ['light', 'dark'])
def test_native_baked_svg_parity(preset, theme, pair_root, artifacts, browser):
    images = {}
    for arm, repo in pair_root.items():
        directory = artifacts[arm, 'workflow'].parent
        output = f'{preset}-{theme}.svg'
        cli(repo, 'export-svg', 'workflow', 'source.json', output, '--theme', theme, '--preset', preset, cwd=directory)
        context, page, errors = view(browser, directory / output, theme=theme, open_ready=False)
        try:
            page.evaluate('async () => { await document.fonts.ready; }')
            assert not errors
            images[arm] = page.screenshot(animations='disabled')
        finally:
            context.close()
    check_visual_parity(browser, images, f'svg-{preset}-{theme}')


def test_visual_gate_rejects_a_changed_render(browser):
    context = browser.new_context(viewport={'width': 30, 'height': 30}, device_scale_factor=1)
    page = context.new_page()
    try:
        page.set_content('<body style="margin:0;background:#fff">')
        original = page.screenshot()
        page.set_content('<body style="margin:0;background:#777">')
        changed = page.screenshot()
        with pytest.raises(AssertionError):
            check_visual_parity(browser, {'original': original, 'minified': changed}, 'negative-control')
    finally:
        context.close()


def test_invalid_input_rejected_by_both_native_finalizers(pair_root, tmp_path):
    for arm, repo in pair_root.items():
        directory = tmp_path / arm
        directory.mkdir()
        (directory / 'invalid.json').write_text('{"diagram_type":"workflow","nodes":[]}')
        result = cli(repo, 'finalize', 'workflow', 'invalid.json', 'diagram.html', '--quality', 'showcase', '--json', cwd=directory, ok=False)
        assert result.returncode != 0
        assert json.loads(result.stdout)['status'] != 'pass'
        assert not (directory / 'diagram.html').exists()


def test_viewer_build_is_current_and_release_discovers_regressions():
    node('scripts/generate-viewer.mjs', '--check')
    discovered = node('scripts/run-tests.mjs', '--list').stdout.splitlines()
    assert 'test/generate-viewer.test.mjs' in discovered
    assert 'test/export-browser.test.mjs' in discovered


def test_staged_skill_carries_the_minified_offline_viewer(tmp_path):
    package = tmp_path / 'package'
    node('scripts/stage-clean-skill.mjs', '--dest', package)
    assert (package / 'assets/template.html').read_bytes() == (REPO / 'archify/assets/template.html').read_bytes()
    package_json = json.loads((package / 'package.json').read_text())
    assert 'esbuild' not in package_json.get('dependencies', {})
    shutil.copyfile(REPO / 'archify/examples/agent-tool-call.workflow.json', tmp_path / 'source.json')
    receipt = node(package / 'bin/archify.mjs', 'finalize', 'workflow', 'source.json', 'diagram.html',
                   '--quality', 'showcase', '--json', cwd=tmp_path,
                   env={'ARCHIFY_UPDATE_CHECK_DISABLED': '1', 'ARCHIFY_CHROME': CHROME})
    assert json.loads(receipt.stdout)['gates'] == GATES


def test_gallery_build_uses_minified_viewer(tmp_path):
    gallery = tmp_path / 'docs'
    node('scripts/build-gallery.mjs', gallery, timeout=180)
    manifest = json.loads((gallery / 'gallery/manifest.json').read_text())
    assert manifest['entryCount'] == len(manifest['entries']) >= len(DIAGRAMS)
    for record in manifest['entries']:
        artifact = (gallery / record['artifact']).read_bytes()
        assert b'<script id="archify-viewer">' in artifact
        assert len(artifact) == record['artifactBytes']
        assert hashlib.sha256(artifact).hexdigest() == record['artifactSha256']
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    save_json(EVIDENCE / 'gallery.json', {'output': str(gallery), 'count': manifest['entryCount']})


def test_native_golden_and_schema_regressions():
    node('test/golden.mjs', timeout=180)


@pytest.mark.parametrize('suites', [
    ['generate-viewer', 'mermaid-workflow-cli', 'mermaid-workflow-import', 'finalize', 'finalize-browser', 'finalize-browser-lifecycle'],
    ['export-browser', 'export-selection-browser', 'export-cleanup-browser', 'toolbar-keyboard-browser', 'menu-modifier-browser'],
    ['route-probe-browser', 'i18n-browser', 'story-choreography-browser', 'desktop-reader-browser',
     'focus-browser', 'reader-layout-browser', 'joint-layout-browser', 'viewer-chrome-layout', 'architecture-delta', 'svg-bake'],
], ids=['build-delivery', 'viewer-exports', 'viewer-interaction'])
def test_native_regression_suites(suites):
    result = node('scripts/run-tests.mjs', '--require-files', *[f'test/{suite}.test.mjs' for suite in suites],
                  timeout=550, env={'ARCHIFY_CHROME': CHROME}, ok=False)
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / f'native-{suites[0]}.log').write_text(result.stdout + result.stderr)
    assert result.returncode == 0, result.stdout + result.stderr


def test_benchmark_size_and_load(artifacts, browser):
    samples = []
    sizes = {}
    for kind in DIAGRAMS:
        sizes[kind] = {}
        for arm in ('original', 'minified'):
            data = artifacts[arm, kind].read_bytes()
            sizes[kind][arm] = {'html_bytes': len(data), 'gzip_bytes': len(gzip.compress(data, mtime=0))}
        assert sizes[kind]['minified']['html_bytes'] <= sizes[kind]['original']['html_bytes'] * .85
        assert sizes[kind]['minified']['gzip_bytes'] < sizes[kind]['original']['gzip_bytes']
        for pair in range(8):
            order = ('original', 'minified') if pair % 2 == 0 else ('minified', 'original')
            for arm in order:
                context, page, errors = view(browser, artifacts[arm, kind], open_ready=False)
                try:
                    timing = page.evaluate('''async () => {
                      await document.fonts.ready;
                      await Archify.layoutStability.whenStable();
                      const ready = performance.now();
                      while (!performance.getEntriesByName('first-contentful-paint').length) {
                        await new Promise(requestAnimationFrame);
                      }
                      const nav = performance.getEntriesByType('navigation')[0];
                      return {fcp_ms: performance.getEntriesByName('first-contentful-paint')[0].startTime,
                              dom_ms: nav.domContentLoadedEventEnd, ready_ms: ready};
                    }''')
                    assert not errors and timing['fcp_ms'] > 0 and timing['ready_ms'] > 0
                    samples.append({'kind': kind, 'arm': arm, 'pair': pair, **timing})
                finally:
                    context.close()
    for kind in DIAGRAMS:
        for arm in ('original', 'minified'):
            runs = [row for row in samples if row['kind'] == kind and row['arm'] == arm]
            sizes[kind][arm].update({name: round(statistics.median(row[name] for row in runs), 2)
                                     for name in ('fcp_ms', 'dom_ms', 'ready_ms')})
    save_json(EVIDENCE / 'benchmark.json', {'chrome': browser.version, 'rounds': 8, 'diagrams': sizes, 'samples': samples})
