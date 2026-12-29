import { defineConfig, InputTransformerFn } from "orval";
import path from "path";

const root = path.resolve(__dirname, "..", "..");
const apiClientReactSrc = path.resolve(root, "lib", "api-client-react", "src");
const apiZodSrc = path.resolve(root, "lib", "api-zod", "src");

// Our exports make assumptions about the title of the API being "Api" (i.e. generated output is `api.ts`).
const titleTransformer: InputTransformerFn = (config) => {
  config.info ??= {};
  config.info.title = "Api";

  return config;
};

// Each protected administrative resource gets a separate generated client.
function adminResource(name: string) {
  const input = { target: `./${name}.yaml` };
  return defineConfig({
    client: {
      input,
      output: {
        workspace: apiClientReactSrc,
        target: name,
        mode: "split",
        clean: true,
        client: "react-query",
        baseUrl: "/api",
        prettier: true,
        override: {
          query: { version: 5 },
          fetch: { includeHttpResponseReturnType: false },
          mutator: {
            path: path.resolve(apiClientReactSrc, "custom-fetch.ts"),
            name: "customFetch",
          },
        },
      },
    },
    validation: {
      input,
      output: {
        workspace: apiZodSrc,
        target: name,
        mode: "split",
        clean: true,
        prettier: true,
        client: "zod",
        override: { zod: { version: 4 } },
      },
    },
  });
}
const quarantine = adminResource("quarantine");
const register = adminResource("register");
const custody = adminResource("custody");
const receipts = adminResource("receipts");
const currency = adminResource("currency");
const clearance = adminResource("clearance");
export default defineConfig({
  quarantineClient: quarantine.client,
  quarantineValidation: quarantine.validation,
  registerClient: register.client,
  registerValidation: register.validation,
  custodyClient: custody.client,
  custodyValidation: custody.validation,
  receiptsClient: receipts.client,
  receiptsValidation: receipts.validation,
  currencyClient: currency.client,
  currencyValidation: currency.validation,
  clearanceClient: clearance.client,
  clearanceValidation: clearance.validation,
  "api-client-react": {
    input: {
      target: "./openapi.yaml",
      override: {
        transformer: titleTransformer,
      },
    },
    output: {
      workspace: apiClientReactSrc,
      target: "generated",
      client: "react-query",
      mode: "split",
      baseUrl: "/api",
      clean: true,
      prettier: true,
      override: {
        query: {
          version: 5,
        },
        fetch: {
          includeHttpResponseReturnType: false,
        },
        mutator: {
          path: path.resolve(apiClientReactSrc, "custom-fetch.ts"),
          name: "customFetch",
        },
      },
    },
  },
  zod: {
    input: {
      target: "./openapi.yaml",
      override: {
        transformer: titleTransformer,
      },
    },
    output: {
      workspace: apiZodSrc,
      client: "zod",
      target: "generated",
      schemas: { path: "generated/types", type: "typescript" },
      mode: "split",
      clean: true,
      prettier: true,
      override: {
        zod: {
          version: 4,
          coerce: {
            query: ["boolean", "number", "string"],
            param: ["boolean", "number", "string"],
            body: ["bigint", "date"],
            response: ["bigint", "date"],
          },
        },
        useDates: true,
        useBigInt: true,
      },
    },
  },
});
