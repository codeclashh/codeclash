import { config } from "dotenv";

// Imported first, because other modules read their settings while loading.
// backend/.env wins over the shared .env in the repository root.
config({ path: [".env", "../.env"] });
