import { activeCodes } from "../../lib/currency-catalogue.mjs";
// One installation run and the state that the wizard page shows.
import {
  backupPassphrase,
  mergeAndWriteSecureEnv,
  readEnv,
} from "./env-file.mjs";
import {
  refuseUnsafeStart,
  setupToken,
  startStack,
  waitForHealth,
} from "./stack.mjs";

const LANGUAGES = ["en", "ar", "fa", "fr", "de", "es", "it", "nl"];
const CURRENCIES = new Set(activeCodes);
const HEALTH_SECONDS = 180;
const KEPT_LINES = 300;

/** The accepted settings, or a sentence that says what is wrong. */
export function readSettings(body) {
  const { port, currency, language } = body;
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    return { error: "Port must be a whole number between 1024 and 65535." };
  if (!CURRENCIES.has(currency))
    return { error: "Choose the default currency of the collection." };
  if (!LANGUAGES.includes(language))
    return { error: "Choose one of the listed languages." };
  return { settings: { port, currency, language } };
}
const blank = () => ({
  installing: false,
  done: false,
  failed: false,
  step: "",
  logs: [],
  setupToken: null,
  recoveryPassphrase: null,
  backupsBlocked: false,
  appUrl: null,
});

export function createInstallation(root, onDone) {
  let state = blank();
  let secrets = [];
  const log = (line) => {
    let text = String(line).trim();
    for (const secret of secrets) text = text.replaceAll(secret, "[hidden]");
    if (text) state.logs = [...state.logs, text].slice(-KEPT_LINES);
  };
  const step = (text) => {
    state.step = text;
    log(text);
  };
  async function work({ port, currency, language }) {
    step("Checking for an earlier installation and a free port...");
    const fresh = !readEnv(root);
    await refuseUnsafeStart(root, port);
    step("Saving settings in .env. Existing values are kept...");
    mergeAndWriteSecureEnv(root, port, currency, language);
    const env = readEnv(root);
    secrets = [...env]
      .filter(([key]) => /PASSWORD|PASSPHRASE|SECRET|TOKEN|KEY/.test(key))
      .map(([, value]) => value)
      .filter((value) => value.length >= 8);
    step("Building and starting the containers. The first run takes minutes...");
    await startStack(root, log);
    step("Waiting for the application to answer...");
    if (!(await waitForHealth(port, HEALTH_SECONDS)))
      throw new Error(
        `The application did not become healthy within ${HEALTH_SECONDS} seconds. Run "docker compose logs collection-manager" in this folder to see why.`,
      );
    state.setupToken = await setupToken(root, port);
    state.recoveryPassphrase = (fresh && backupPassphrase(env)) || null;
    state.backupsBlocked = backupPassphrase(env).length < 8;
    state.appUrl = `http://127.0.0.1:${port}`;
    step("Mondoir Collection Manager is running.");
    state.done = true;
    onDone();
  }
  return {
    get busy() {
      return state.installing;
    },
    view: () => state,
    /** Claim the only slot before anything asynchronous happens. */
    claim() {
      state = { ...blank(), installing: true };
    },
    release() {
      state = blank();
    },
    forget() {
      state = blank();
      secrets = [];
    },
    async run(settings) {
      try {
        await work(settings);
      } catch (err) {
        state.failed = true;
        step(err instanceof Error ? err.message : "Installation failed.");
      } finally {
        state.installing = false;
      }
    },
  };
}
