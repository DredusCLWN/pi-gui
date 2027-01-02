export function label(price) {
<<<<<<< HEAD
  return `price: ${price} RUB`;
=======
  const n = Number(price).toLocaleString('en-US');
  return `price: ${n}`;
>>>>>>> tmp-b
}
