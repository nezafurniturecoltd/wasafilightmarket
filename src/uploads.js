import multer from "multer";

/** Runs a multer middleware and redirects with a message instead of crashing. */
export function upload(middleware, redirectTo, fixedMessage) {
  return (req, res, next) => {
    middleware(req, res, (err) => {
      if (!err) return next();
      const msg = err.code === "LIMIT_FILE_SIZE" ? "A photo is too large"
        : err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE" ? "Too many photos selected"
        : "Upload failed";
      const destination = typeof redirectTo === "function" ? redirectTo(req) : redirectTo;
      res.redirect(`${destination}?error=${encodeURIComponent(fixedMessage || msg)}`);
    });
  };
}

export const memory = (maxMb, maxFiles) =>
  multer({ storage: multer.memoryStorage(), limits: { fileSize: maxMb * 1024 * 1024, files: maxFiles } });
