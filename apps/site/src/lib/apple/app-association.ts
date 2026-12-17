const bundle_id = "com.artisanstreet.editor";

export const app_association = (team_id: string) =>
  /^[A-Z0-9]{10}$/.test(team_id)
    ? Response.json({ webcredentials: { apps: [`${team_id}.${bundle_id}`] } })
    : new Response(null, { status: 404 });
