// @vitest-environment node
import { describe, expect, it } from "vitest";
import { providerChildEnv } from "./child-env";

// Synthetic values only.
const source: NodeJS.ProcessEnv = {
  PATH: "C:\\Windows\\System32",
  SystemRoot: "C:\\Windows",
  USERPROFILE: "C:\\Users\\synthetic",
  JAVA_HOME: "D:\\jdk",
  VULKAN_SDK: "D:\\VulkanSDK",
  HTTPS_PROXY: "http://proxy.invalid:8080",
  NODE_EXTRA_CA_CERTS: "C:\\ca.pem",
  GITHUB_TOKEN: "ghp_synthetic",
  gh_token: "lowercase-synthetic",
  AWS_SECRET_ACCESS_KEY: "synthetic",
  AWS_ACCESS_KEY_ID: "synthetic",
  DATABASE_PASSWORD: "synthetic",
  STRIPE_API_KEY: "synthetic",
  MY_PRIVATE_KEY: "synthetic",
  OPENAI_API_KEY: "sk-synthetic-openai",
  CODEX_API_KEY: "synthetic-codex",
  ANTHROPIC_API_KEY: "sk-ant-synthetic",
  ANTHROPIC_BASE_URL: "https://api.invalid",
  CLAUDE_CODE_OAUTH_TOKEN: "synthetic-oauth",
  ELECTRON_RUN_AS_NODE: "1",
  NODE_OPTIONS: "--require evil.js",
};

describe("providerChildEnv", () => {
  it("keeps toolchain and network settings for agent tools", () => {
    const env = providerChildEnv("claude", source);
    for (const name of [
      "PATH",
      "SystemRoot",
      "USERPROFILE",
      "JAVA_HOME",
      "VULKAN_SDK",
      "HTTPS_PROXY",
      "NODE_EXTRA_CA_CERTS",
      "ANTHROPIC_BASE_URL",
    ]) {
      expect(env[name]).toBe(source[name]);
    }
  });

  it("removes unrelated credentials, case-insensitively", () => {
    for (const provider of ["codex", "claude"] as const) {
      const env = providerChildEnv(provider, source);
      for (const name of [
        "GITHUB_TOKEN",
        "gh_token",
        "AWS_SECRET_ACCESS_KEY",
        "AWS_ACCESS_KEY_ID",
        "DATABASE_PASSWORD",
        "STRIPE_API_KEY",
        "MY_PRIVATE_KEY",
        "ELECTRON_RUN_AS_NODE",
        "NODE_OPTIONS",
      ]) {
        expect(env, `${provider} ${name}`).not.toHaveProperty(name);
      }
    }
  });

  it("keeps only the provider's own authentication variables", () => {
    const claude = providerChildEnv("claude", source);
    expect(claude.ANTHROPIC_API_KEY).toBe(source.ANTHROPIC_API_KEY);
    expect(claude.CLAUDE_CODE_OAUTH_TOKEN).toBe(source.CLAUDE_CODE_OAUTH_TOKEN);
    expect(claude).not.toHaveProperty("OPENAI_API_KEY");
    expect(claude).not.toHaveProperty("CODEX_API_KEY");

    const codex = providerChildEnv("codex", source);
    expect(codex.OPENAI_API_KEY).toBe(source.OPENAI_API_KEY);
    expect(codex.CODEX_API_KEY).toBe(source.CODEX_API_KEY);
    expect(codex).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(codex).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");
  });

  it("does not mutate the source environment", () => {
    const copy = { ...source };
    providerChildEnv("codex", source);
    expect(source).toEqual(copy);
  });
});
