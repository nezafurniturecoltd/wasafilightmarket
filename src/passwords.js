export function isStrongPassword(password) {
  return typeof password === "string" &&
    password.length >= 12 &&
    password.length <= 200 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9\s]/.test(password);
}
