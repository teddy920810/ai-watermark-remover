import { mkdtempSync, mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = path.resolve(import.meta.dirname, '../../../scripts/build-target.mjs');
const directories: string[] = [];
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'watermark-blog-preview-')); directories.push(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
  const commit = () => { git('add', '.'); git('-c', 'user.name=CI fixture', '-c', 'user.email=ci@example.test', 'commit', '-qm', 'fixture'); return git('rev-parse', 'HEAD'); };
  git('init', '--initial-branch=main'); put('src/pages/app/image.astro', 'original app'); commit();
  git('remote', 'add', 'origin', root); git('switch', '-c', 'codex/blog-batch20-20261204');
  git('config', `url.${pathToFileURL(root).href}.insteadOf`, 'https://github.com/fixture-owner/fixture-repo.git');
  put('src/content/blog/example.md', '---\ndraft: true\n---\n![Example](/uploads/blog-20261204/example/figure-1.jpg)');
  put('public/uploads/blog-20261204/example/figure-1.jpg', 'image fixture');
  return { root, git, put, commit };
}
function decision(root: string, head: string, target = 'app', env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [script, 'ignore', target], { cwd: root, encoding: 'utf8', env: { ...process.env,
    VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'codex/blog-batch20-20261204', VERCEL_GIT_COMMIT_SHA: head,
    VERCEL_GIT_PROVIDER: 'github', VERCEL_GIT_REPO_OWNER: 'fixture-owner', VERCEL_GIT_REPO_SLUG: 'fixture-repo',
    VERCEL_GIT_PREVIOUS_SHA: '', ...env } });
}
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });

describe('scheduled pure-blog App preview pilot', () => {
  it('verifies current main without an origin remote from the nested Vercel App directory', () => {
    const f = fixture(); const head = f.commit(); f.git('remote', 'remove', 'origin');
    const cwd = path.join(f.root, 'apps/app'); mkdirSync(cwd, { recursive: true });
    expect(decision(cwd, head).status).toBe(0);
  });
  it('retains the build when GitHub repository metadata is absent or invalid', () => {
    const f = fixture(); const head = f.commit();
    const invalid: Array<Record<string, string>> = [{ VERCEL_GIT_PROVIDER: 'gitlab' }, { VERCEL_GIT_REPO_OWNER: '' }, { VERCEL_GIT_REPO_OWNER: '../wrong' }, { VERCEL_GIT_REPO_SLUG: '../wrong' }];
    for (const env of invalid) {
      expect(decision(f.root, head, 'app', env).status).toBe(1);
    }
  });
  it('skips the first App build while retaining Site preview without a previous deployment', () => {
    const f = fixture(); const head = f.commit();
    expect(decision(f.root, head).status).toBe(0);
    expect(decision(f.root, head, 'site').status).toBe(1);
    expect(decision(f.root, head, 'app', { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }).status).toBe(1);
    expect(decision(f.root, head, 'app', { VERCEL_GIT_COMMIT_REF: 'codex/ordinary-development' }).status).toBe(1);
    expect(decision(f.root, head, 'app', { VERCEL_GIT_PREVIOUS_SHA: head }).status).toBe(1);
  });
  it.each(['src/pages/app/image.astro', 'src/styles/global.css', 'public/uploads/shared.jpg', 'src/content/landing-pages/tool.json', 'docs/example.md', 'package.json'])('builds when the complete branch also changes %s', file => {
    const f = fixture(); f.put(file, 'changed shared input'); const head = f.commit();
    f.put('src/content/blog/example.md', 'another blog-only commit'); const next = f.commit();
    expect(decision(f.root, next, 'app', { VERCEL_GIT_PREVIOUS_SHA: head }).status).toBe(1);
  });
  it('builds for missing main, wrong head, deleted images, and unrelated image additions', () => {
    const f = fixture(); const head = f.commit();
    expect(decision(f.root, 'a'.repeat(40)).status).toBe(1);
    f.put('public/uploads/blog-20261204/other/figure-1.jpg', 'unreferenced');
    expect(decision(f.root, f.commit()).status).toBe(1);
    f.git('switch', 'main'); f.git('merge', '--ff-only', head); f.git('switch', 'codex/blog-batch20-20261204');
    rmSync(path.join(f.root, 'public/uploads/blog-20261204/example/figure-1.jpg'));
    expect(decision(f.root, f.commit()).status).toBe(1);
    f.git('remote', 'remove', 'origin');
    f.git('config', '--unset', `url.${pathToFileURL(f.root).href}.insteadOf`);
    f.git('config', `url.${pathToFileURL(path.join(f.root, 'unavailable')).href}.insteadOf`, 'https://github.com/fixture-owner/fixture-repo.git');
    expect(decision(f.root, f.git('rev-parse', 'HEAD')).status).toBe(1);
  });
  it('builds when a non-blog file is renamed into a blog or an image-only branch has no article', () => {
    const f = fixture();
    renameSync(path.join(f.root, 'src/pages/app/image.astro'), path.join(f.root, 'src/content/blog/moved.md'));
    expect(decision(f.root, f.commit()).status).toBe(1);
    const images = fixture(); rmSync(path.join(images.root, 'src/content/blog/example.md'));
    expect(decision(images.root, images.commit()).status).toBe(1);
  });
});
