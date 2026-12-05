'use strict';
/* Minimal GitHub REST client for saving the site's data as one commit.
   The token stays in this browser only and is sent only to api.github.com. */
(function (global) {
  const API = 'https://api.github.com';

  function bytesToB64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const textToB64 = (t) => bytesToB64(new TextEncoder().encode(t));
  function b64ToText(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(u8);
  }

  class GitHub {
    constructor({ owner, repo, branch, token }) {
      if (!/^[A-Za-z0-9-]+$/.test(owner || '')) throw new Error('İstifadəçi/təşkilat adı yanlışdır');
      if (!/^[A-Za-z0-9._-]+$/.test(repo || '')) throw new Error('Repozitoriya adı yanlışdır');
      this.owner = owner; this.repo = repo; this.branch = branch || ''; this.token = token;
    }
    async req(path, opts = {}) {
      const res = await fetch(API + path, {
        ...opts,
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: 'Bearer ' + this.token, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
        cache: 'no-store',
      });
      if (!res.ok) {
        let m = ''; try { m = (await res.json()).message || ''; } catch { /* empty */ }
        const e = new Error(`GitHub ${res.status}${m ? ': ' + m : ''}`); e.status = res.status; throw e;
      }
      return res.status === 204 ? null : res.json();
    }
    get base() { return `/repos/${this.owner}/${this.repo}`; }
    async connect() {
      const info = await this.req(this.base);
      if (!info.permissions || !info.permissions.push) throw new Error('Bu token-in repozitoriyaya yazma icazəsi yoxdur (Contents: Read and write lazımdır).');
      if (!this.branch) this.branch = info.default_branch;
      return info;
    }
    async head() { return (await this.req(`${this.base}/git/ref/heads/${encodeURIComponent(this.branch)}`)).object.sha; }
    async readText(path, ref) {
      const r = await this.req(`${this.base}/contents/${path}?ref=${encodeURIComponent(ref || this.branch)}`);
      return { text: b64ToText(r.content), sha: r.sha };
    }
    /* files: [{path, b64}] to add/replace; remove: [path] to delete. One commit. */
    async commit({ parent, files, remove, message }) {
      const baseTree = (await this.req(`${this.base}/git/commits/${parent}`)).tree.sha;
      const tree = [];
      for (const f of files) {
        const blob = await this.req(`${this.base}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: f.b64, encoding: 'base64' }) });
        tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      for (const p of remove || []) tree.push({ path: p, mode: '100644', type: 'blob', sha: null });
      const t = await this.req(`${this.base}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: baseTree, tree }) });
      const c = await this.req(`${this.base}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: t.sha, parents: [parent] }) });
      await this.req(`${this.base}/git/refs/heads/${encodeURIComponent(this.branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha, force: false }) });
      return c.sha;
    }
  }
  global.GitHub = GitHub; global.B64 = { bytesToB64, textToB64, b64ToText };
})(window);
