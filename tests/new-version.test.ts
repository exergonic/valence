/** When a page left open is told the site has been updated (ui/new-version.ts). */
import { describe, expect, it } from 'vitest';
import { buildFiles, isAnotherBuild } from '../src/ui/new-version';

const page = (script: string, style: string, base = '/valence/') => `<!doctype html><head>
  <link rel="icon" type="image/svg+xml" href="${base}favicon.svg" />
  <script type="module" crossorigin="" src="${base}assets/${script}"></script>
  <link rel="stylesheet" crossorigin href="${base}assets/${style}"></head>`;
const open = buildFiles(page('index-Ab_c-123.js', 'index-Xyz.css'));

describe('a new version', () => {
  it('reads the built files a front page names, on either site', () => {
    expect(open).toEqual(['index-Ab_c-123.js', 'index-Xyz.css']);
    expect(buildFiles(page('index-Ab_c-123.js', 'index-Xyz.css', '/'))).toEqual(open);
  });

  it('is one whose script or stylesheet has another name', () => {
    expect(isAnotherBuild(open, buildFiles(page('index-Ab_c-123.js', 'index-Xyz.css')))).toBe(false);
    expect(isAnotherBuild(open, buildFiles(page('index-New45.js', 'index-Xyz.css')))).toBe(true);
    expect(isAnotherBuild(open, buildFiles(page('index-Ab_c-123.js', 'index-New.css')))).toBe(true);
  });

  it('is not guessed at from an answer that is no page of Valence’s, nor on the dev server', () => {
    expect(isAnotherBuild(open, buildFiles('<html><body>Sign in to the hotel’s Wi-Fi</body></html>'))).toBe(false);
    expect(isAnotherBuild(buildFiles('<script type="module" src="/valence/src/main.ts"></script>'), open)).toBe(false);
  });
});
