// scrypt$N$r$p$salt$key since 1.3.0. Earlier passwords carry no settings and were
// made with N=16384, r=8, p=1; they are upgraded at the next sign-in. Only these
// two forms are accepted, so a restored file cannot ask for unbounded work.
export const PASSWORD_COST = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export const PASSWORD_PREFIX = `scrypt$${PASSWORD_COST.N}$${PASSWORD_COST.r}$${PASSWORD_COST.p}$`;
export const STORED_PASSWORD = /^scrypt\$(?:32768\$8\$3\$)?[a-f0-9]{32}\$[a-f0-9]{128}$/;
export const needsRehash = (stored: string | null) => !!stored && STORED_PASSWORD.test(stored) && !stored.startsWith(PASSWORD_PREFIX);
