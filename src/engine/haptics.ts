const vibrate = (pattern: number | number[]) => {
  if ('vibrate' in navigator) navigator.vibrate(pattern);
};

export const haptics = {
  tap: () => vibrate(10),
  success: () => vibrate([12, 30, 12]),
  fail: () => vibrate([40, 30, 40]),
};
