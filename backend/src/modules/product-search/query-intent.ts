import { fold, understand } from './ranking';

// The literal-only route is for queries with no recognizable catalog intent.
// Keep the original text for retrieval and let the existing price and exclusion
// parser handle the unmodified query.
const beautyLanguage =
  /\b(?:salicylic acid|centella asiatica|azelaic acid|glycolic acid|panthenol|ceramide|quang tham|che khuyet diem|lop nen|lam sach (?:lan )?da|eyeliner|bb cream|cc cream|lip tint|concealer|primer)\b/;

export function catalogIntent(text: string) {
  const intent = understand(text);
  const q = fold(text);
  if (intent.literal && beautyLanguage.test(q)) intent.literal = undefined;

  // Hair treatments also use the terms "serum" and "tinh chất".
  if (
    intent.categoryName === 'Serum và tinh chất' &&
    /\b(?:toc|hair|scalp)\b/.test(q)
  ) {
    intent.categoryName = undefined;
    intent.expandCategory = false;
  }
  return intent;
}
