export const rmCoaDetailKeys = [
  "materialName",
  "supplierName",
  "manufacturer",
  "itemCode",
  "category",
  "precautions",
] as const;
export type RmCoaDetails = Record<(typeof rmCoaDetailKeys)[number], string>;
export type RmCoaReviewedInput = {
  reviewed: boolean;
  details: RmCoaDetails;
  parameters: {
    name: string;
    specification: string;
    method: string;
    reference: string;
  }[];
};
export function rmCoaNumericLimits(specification: string) {
  const n = "[+-]?(?:[0-9]+(?:[.][0-9]+)?|[.][0-9]+)";
  let m: RegExpMatchArray | null;
  const s = specification.replace(/\s+/g, " ").trim();
  if (
    (m = s.match(
      new RegExp(`^(${n})\\s*(?:-|–|to)\\s*(${n})(?:\\s*[%a-zA-Z/°]+)?$`, "i"),
    ))
  )
    return { min: Number(m[1]), max: Number(m[2]) };
  if (
    (m = s.match(
      new RegExp(
        `^(?:min(?:imum)?[.:]?|>=|≥)\\s*(${n})(?:\\s*[%a-zA-Z/°]+)?$`,
        "i",
      ),
    ))
  )
    return { min: Number(m[1]), max: null };
  if (
    (m = s.match(
      new RegExp(
        `^(?:max(?:imum)?[.:]?|<=|≤)\\s*(${n})(?:\\s*[%a-zA-Z/°]+)?$`,
        "i",
      ),
    ))
  )
    return { min: null, max: Number(m[1]) };
  return { min: null, max: null };
}
export function validateRmCoaInput(raw: unknown) {
  const input = raw as RmCoaReviewedInput;
  if (!input || input.reviewed !== true)
    throw new Error(
      "Check the extracted material details and every specification before saving.",
    );
  const text = (v: unknown, label: string, max: number, required = false) => {
    if (
      typeof v !== "string" ||
      v.length > max ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v) ||
      (required && !v.trim())
    )
      throw new Error(
        `${label} ${required ? "is required and " : ""}must be at most ${max} characters.`,
      );
    return v.trim();
  };
  if (
    !input.details ||
    !Array.isArray(input.parameters) ||
    input.parameters.length < 1 ||
    input.parameters.length > 100
  )
    throw new Error("Enter between 1 and 100 parameter rows.");
  const details = Object.fromEntries(
    rmCoaDetailKeys.map((key) => [
      key,
      text(
        input.details[key],
        key,
        ["manufacturer", "precautions"].includes(key) ? 2000 : 300,
        key === "materialName",
      ),
    ]),
  ) as RmCoaDetails;
  const parameters = input.parameters.map((p, index) => {
    if (!p || "result" in p || "actual" in p || "conformity" in p)
      throw new Error(
        "Batch results cannot be saved in a reusable specification.",
      );
    const specification = text(
        p.specification,
        `Specification ${index + 1}`,
        2000,
        true,
      ),
      limits = rmCoaNumericLimits(specification);
    if (limits.min !== null && limits.max !== null && limits.min > limits.max)
      throw new Error(`Specification ${index + 1}: minimum exceeds maximum.`);
    return {
      id: `p${23 + index}`,
      row: 23 + index,
      name: text(p.name, `Parameter ${index + 1}`, 300, true),
      specification,
      reference: text(
        p.reference || "Supplier COA",
        "Acceptance reference",
        1000,
      ),
      method: text(p.method || "As per COA supplier", "Method", 1000),
      ...limits,
    };
  });
  return { details, parameters };
}
