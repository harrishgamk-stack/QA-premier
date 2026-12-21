import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rmAllConform,
  rmReportIssues,
  type RmParameter,
  type RmReportData,
  type RmSpecification,
} from "../src/lib/rm-inspection-domain";
const parameters: RmParameter[] = [
  {
    id: "p1",
    name: "pH",
    specification: "8.0 - 8.6",
    reference: "TDS",
    method: "As per COA supplier",
    min: 8,
    max: 8.6,
    row: 23,
  },
  {
    id: "p2",
    name: "Colour",
    specification: "White",
    reference: "Standard",
    method: "Visual",
    min: null,
    max: null,
    row: 24,
  },
  {
    id: "p3",
    name: "Packaging",
    specification: "Intact",
    reference: "Standard",
    method: "Physical",
    min: null,
    max: null,
    row: 25,
  },
];
const spec = { status: "Approved", data: { parameters } } as RmSpecification;
const data: RmReportData = {
  samplingSize: "100 g",
  coaReceived: true,
  coaVerified: true,
  coaReference: "SYN-COA",
  remarks: "",
  allConformUsed: false,
  results: {},
};
test("All conform records explicit conformity without inventing numerical results", () => {
  const next = rmAllConform(parameters, data);
  assert(next.allConformUsed);
  assert.equal(next.results.p1.actual, "");
  assert.equal(next.results.p1.conformity, "Conform");
  assert.deepEqual(rmReportIssues(spec, next), []);
  assert.deepEqual(data.results, {});
});
test("All conform preserves failures and out-of-range or invalid actuals", () => {
  for (const actual of ["9", "not numeric"]) {
    const next = rmAllConform(parameters, {
      ...data,
      results: {
        p1: { actual, conformity: "Conform" },
        p2: { actual: "Brown", conformity: "Not Conform" },
      },
    });
    assert.equal(next.results.p2.conformity, "Not Conform");
    assert.equal(next.results.p1.actual, actual);
    assert.equal(rmReportIssues(spec, next).length, 2);
  }
});
test("Missing sampling, unverified COA and unapproved specification block release", () => {
  const next = rmAllConform(parameters, {
    ...data,
    samplingSize: "",
    coaVerified: false,
  });
  assert.equal(rmReportIssues({ ...spec, status: "Draft" }, next).length, 3);
  assert.equal(
    rmReportIssues(spec, {
      ...rmAllConform(parameters, data),
      results: {
        p1: { actual: "8.6", conformity: "Conform" },
        p2: { actual: "", conformity: "Conform" },
        p3: { actual: "", conformity: "Conform" },
      },
    }).length,
    0,
  );
});
