import { z } from "zod";

const transferSchema = z.object({
  bank: z.string(),
  accountNumber: z.string(),
  accountName: z.string(),
  amount: z.number().int().positive(),
  content: z.string().regex(/^GU[A-F0-9]{32}$/),
  mode: z.enum(["sandbox", "live"]),
  hostedTest: z.literal(false).optional(),
});
const hostedSchema = transferSchema.pick({ amount: true, content: true }).extend({
  hostedTest: z.literal(true),
  mode: z.literal("sandbox"),
  bank: z.string().regex(/^[A-Za-z0-9_-]{2,32}$/).optional(),
  accountNumber: z.string().regex(/^[A-Za-z0-9]{1,40}$/).optional(),
});

export function parseSepayTransfer(raw: string | null | undefined) {
  try {
    const input = JSON.parse(raw || "null");
    const demo = hostedSchema.safeParse(input);
    const data = demo.success
      ? {
          ...demo.data,
          bank: demo.data.bank ?? "",
          accountName: "",
          accountNumber: demo.data.accountNumber ?? "",
        }
      : transferSchema.parse(input);
    if (data.hostedTest && (!data.bank || !data.accountNumber))
      return { ...data, imageUrl: "" };
    // Build the image URL from validated fields, never render an arbitrary URL from storage.
    const image = new URL("https://vietqr.app/img");
    const fields = {
      acc: data.accountNumber,
      bank: data.bank,
      amount: String(data.amount),
      des: data.content,
      ...(data.hostedTest ? {} : { holder: data.accountName }),
      template: "compact",
    };
    for (const [key, value] of Object.entries(fields)) image.searchParams.set(key, value);
    return { ...data, imageUrl: image.href };
  } catch {
    return null;
  }
}
