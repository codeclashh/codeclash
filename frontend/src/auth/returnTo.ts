// Remembers the page that asked for a sign-in, across the trip to Google and back.
const KEY = "trivia.returnTo";

export const rememberPage = (path: string): void => sessionStorage.setItem(KEY, path);
export const forgetPage = (): void => sessionStorage.removeItem(KEY);
export const rememberedPage = (): string | null => sessionStorage.getItem(KEY);
