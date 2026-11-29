export type CodesignIdentity = {
  hash: string;
  name: string;
};

export type DevSignChoice = {
  identity: string;
  label: string;
  stable: boolean;
  explicit: boolean;
};

export function parseCodesignIdentities(stdout: string): CodesignIdentity[] {
  const results: CodesignIdentity[] = [];
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const match = line.match(/^\s*\d+\)\s+([0-9A-Fa-f]{40})\s+"([^"]+)"/);
    if (match) {
      results.push({ hash: match[1].toUpperCase(), name: match[2] });
    }
  }
  return results;
}

export function selectDevMacSignIdentity(
  identities: CodesignIdentity[],
  env: NodeJS.ProcessEnv = process.env,
): DevSignChoice {
  const override = env.WORKHORSE_DEV_SIGN_IDENTITY?.trim() ?? "";
  if (override === "-") {
    return { identity: "-", label: "ad-hoc (forced)", stable: false, explicit: true };
  }
  if (override) {
    return { identity: override, label: override, stable: true, explicit: true };
  }
  const dedicated = identities.find((item) => item.name.trim().toLowerCase() === "go7 workhorse dev");
  if (dedicated) {
    return { identity: dedicated.hash, label: dedicated.name, stable: true, explicit: false };
  }
  const devCerts = identities
    .filter((item) => item.name.startsWith("Apple Development:"))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (devCerts.length > 0) {
    const picked = devCerts[0];
    return { identity: picked.hash, label: picked.name, stable: true, explicit: false };
  }
  return {
    identity: "-",
    label: "ad-hoc (no local Apple Development or Go7 Workhorse Dev cert)",
    stable: false,
    explicit: false,
  };
}

export function devCodesignArgs(
  target: string,
  choice: Pick<DevSignChoice, "identity" | "stable">,
  entitlementsPath?: string,
): string[] {
  if (choice.stable) {
    return [
      "--force",
      "--sign",
      choice.identity,
      "--timestamp=none",
      ...(entitlementsPath ? ["--entitlements", entitlementsPath] : []),
      target,
    ];
  }
  return ["--force", "--sign", "-", target];
}
