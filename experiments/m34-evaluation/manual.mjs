// Starting point for a single chair line with valid quantity and no coupon.
export function open() {
  const fields = { consent: false };
  let quote;
  let reviewing = false;
  function canBuy() {
    return Boolean(quote && fields.consent);
  }
  return {
    read: (name) => fields[name],
    set(name, value) {
      if (!Object.hasOwn(fields, name) || reviewing) throw new Error(name);
      fields[name] = value;
    },
    quote() {
      quote = "A";
    },
    changeQuantity() {
      fields.consent = false;
      quote = "B";
    },
    next() {
      if (reviewing) return false;
      reviewing = canBuy();
      return reviewing;
    },
    back() {
      if (!reviewing) throw new Error("not reviewing");
      reviewing = false;
    },
    submit: () => (reviewing && canBuy() ? quote : undefined),
  };
}
