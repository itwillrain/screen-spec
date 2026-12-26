export const names = ["合計", "金額への同意", "搬入経路", "購入手続きへ"];
export const steps = [
  "カートを開く",
  "見積を依頼",
  "見積Aを受信",
  "金額に同意",
  "搬入経路を確認",
  "数量を3脚に変更",
  "見積Bを受信",
  "金額に同意",
  "購入手続きへ",
];
export function values(frame) {
  return Object.fromEntries(
    frame.items.map(({ visible, value, available }, i) => {
      const display = [
        Number(value).toLocaleString("ja-JP") + "円",
        value ? "オン" : "オフ",
        value ? "確認済み" : "未確認",
        available ? "可能" : "不可",
      ][i];
      return [names[i], visible ? display : "非表示"];
    }),
  );
}
