import assert from "node:assert/strict";
import { test } from "node:test";
import { freePlan, grantFromPayment, isPro, PRO_PERIOD_DAYS } from "./plans.js";

const DAY = 86_400_000;
const paid = (id: string, at: string) => ({ payment_id: id, business_id: "pastis", paid_at: at });

test("first payment: Pro for one period from when they paid", () => {
  const p = grantFromPayment(freePlan("pastis"), paid("pay_1", "2026-12-13T08:00:00Z"));
  assert.equal(p.plan, "pro");
  assert.equal(new Date(p.pro_until!).getTime(), Date.parse("2026-12-13T08:00:00Z") + PRO_PERIOD_DAYS * DAY);
  assert.ok(isPro(p, new Date("2026-12-20T00:00:00Z")));
});

test("the same webhook twice changes nothing", () => {
  const once = grantFromPayment(freePlan("pastis"), paid("pay_1", "2026-12-13T08:00:00Z"));
  assert.deepEqual(grantFromPayment(once, paid("pay_1", "2026-12-13T08:00:00Z")), once);
});

test("renewal before Pro runs out adds a period on top", () => {
  const first = grantFromPayment(freePlan("pastis"), paid("pay_1", "2026-12-13T08:00:00Z"));
  const second = grantFromPayment(first, paid("pay_2", "2027-01-10T08:00:00Z"));
  assert.equal(new Date(second.pro_until!).getTime(), new Date(first.pro_until!).getTime() + PRO_PERIOD_DAYS * DAY);
});

test("paying again after Pro lapsed starts from the new payment", () => {
  const first = grantFromPayment(freePlan("pastis"), paid("pay_1", "2026-01-01T00:00:00Z"));
  const later = grantFromPayment(first, paid("pay_2", "2026-06-01T00:00:00Z"));
  assert.equal(new Date(later.pro_until!).getTime(), Date.parse("2026-06-01T00:00:00Z") + PRO_PERIOD_DAYS * DAY);
});
