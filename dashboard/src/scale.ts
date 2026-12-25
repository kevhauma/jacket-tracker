/** The first of 1, 2, 5, 10, 20, 50… that is at least `value`. */
export const niceStep = (value: number): number => {
  const power = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return [1, 2, 5, 10].map(factor => factor * power).find(step => step >= value)!;
};

export const heatLevels = 5;

/** How many events one shade covers, so that the busiest cell lands on the darkest shade. */
export const heatStep = (max: number): number => {
  const step = max / heatLevels;
  const rounding = step <= 10 ? 1 : 10 ** Math.floor(Math.log10(step)) / 2;
  return Math.max(1, Math.ceil(step / rounding) * rounding);
};

/** 0 for an empty cell, else 1 to `heatLevels`. */
export const heatLevel = (count: number, step: number): number => Math.min(heatLevels, Math.ceil(count / step));
