import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";

test("a QA seller signs in to the provider app", async ({ page }) => {
  await signIn(page, "qa-seller", "/");
  await expect(page).toHaveURL(/dashboard/, { timeout: 30_000 });
});
