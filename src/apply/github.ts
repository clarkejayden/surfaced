/**
 * GitHub, for the Apply agent: read a repo, then commit the agent's changes to
 * a new branch and open a pull request. Never pushes to the default branch.
 *
 * Auth: GITHUB_TOKEN, a fine-grained token scoped to the owner's repo with
 * Contents and Pull requests read/write. (A GitHub App install replaces it later.)
 */

export interface RepoInfo {
  full_name: string;
  default_branch: string;
  html_url: string;
  private: boolean;
}

export interface GitHub {
  repos(): Promise<RepoInfo[]>;
  repo(fullName: string): Promise<RepoInfo>;
  /** Every file path on the branch (blobs only). */
  tree(fullName: string, branch: string): Promise<string[]>;
  read(fullName: string, path: string, ref: string): Promise<string | undefined>;
  /** One commit with every change on a new branch off `base`, then a PR. */
  openPullRequest(fullName: string, opts: { base: string; branch: string; title: string; body: string; message: string; files: Record<string, string> }): Promise<{ url: string; number: number; sha: string }>;
  /** A preview deployment URL for a commit (Vercel / Netlify post one as a deployment status), if any yet. */
  previewUrl(fullName: string, sha: string): Promise<string | undefined>;
}

export const hasGitHubToken = () => !!process.env.GITHUB_TOKEN?.trim();

export function gitHub(token = process.env.GITHUB_TOKEN?.trim() ?? ""): GitHub {
  const api = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetch(`https://api.github.com${path}`, {
      ...init,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
        "user-agent": "surfaced-apply-agent",
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`GitHub ${init.method ?? "GET"} ${path.split("?")[0]}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T;
  };
  const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

  return {
    async repos() {
      const list = await api<RepoInfo[]>("/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member");
      return list.map(({ full_name, default_branch, html_url, private: p }) => ({ full_name, default_branch, html_url, private: p }));
    },
    async repo(fullName) {
      const r = await api<RepoInfo>(`/repos/${fullName}`);
      return { full_name: r.full_name, default_branch: r.default_branch, html_url: r.html_url, private: r.private };
    },
    async tree(fullName, branch) {
      const t = await api<{ tree: Array<{ path: string; type: string }> }>(`/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
      return t.tree.filter((e) => e.type === "blob").map((e) => e.path);
    },
    async read(fullName, path, ref) {
      try {
        const f = await api<{ content?: string; encoding?: string }>(`/repos/${fullName}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`);
        return f.content && f.encoding === "base64" ? Buffer.from(f.content, "base64").toString("utf8") : undefined;
      } catch {
        return undefined;
      }
    },
    async openPullRequest(fullName, o) {
      const base = await api<{ object: { sha: string } }>(`/repos/${fullName}/git/ref/heads/${encodeURIComponent(o.base)}`);
      const baseCommit = await api<{ tree: { sha: string } }>(`/repos/${fullName}/git/commits/${base.object.sha}`);
      const tree = await api<{ sha: string }>(`/repos/${fullName}/git/trees`, {
        method: "POST",
        body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree: Object.entries(o.files).map(([path, content]) => ({ path, mode: "100644", type: "blob", content })) }),
      });
      const commit = await api<{ sha: string }>(`/repos/${fullName}/git/commits`, { method: "POST", body: JSON.stringify({ message: o.message, tree: tree.sha, parents: [base.object.sha] }) });
      await api(`/repos/${fullName}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${o.branch}`, sha: commit.sha }) });
      const pr = await api<{ html_url: string; number: number }>(`/repos/${fullName}/pulls`, { method: "POST", body: JSON.stringify({ title: o.title, body: o.body, head: o.branch, base: o.base }) });
      return { url: pr.html_url, number: pr.number, sha: commit.sha };
    },
    async previewUrl(fullName, sha) {
      const deps = await api<Array<{ id: number; environment: string }>>(`/repos/${fullName}/deployments?sha=${sha}&per_page=10`).catch(() => []);
      for (const d of deps) {
        const statuses = await api<Array<{ state: string; environment_url?: string; target_url?: string }>>(`/repos/${fullName}/deployments/${d.id}/statuses?per_page=5`).catch(() => []);
        const ok = statuses.find((s) => s.state === "success" && (s.environment_url || s.target_url));
        if (ok) return ok.environment_url || ok.target_url;
      }
      return undefined;
    },
  };
}
