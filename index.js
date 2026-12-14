// Cloudflare Worker: fires on a cron schedule and starts the GitHub Actions workflow.
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(dispatch(env));
  },

  // Optional: open the worker URL with ?key=<TRIGGER_KEY> to test manually
  async fetch(request, env) {
    const url = new URL(request.url);
    if (env.TRIGGER_KEY && url.searchParams.get("key") === env.TRIGGER_KEY) {
      await dispatch(env);
      return new Response("Triggered");
    }
    return new Response("Not found", { status: 404 });
  },
};

async function dispatch(env) {
  const res = await fetch(
    `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/morning-todo.yml/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "morning-todo-worker",
      },
      body: JSON.stringify({ ref: env.GITHUB_BRANCH || "main" }),
    }
  );
  if (res.status !== 204) {
    throw new Error(`GitHub dispatch failed: ${res.status} ${await res.text()}`);
  }
}
