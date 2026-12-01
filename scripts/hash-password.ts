import readline from "readline";
import { hashPassword } from "../src/server/password";

// Usage: npm run hash-password
// Prints a value for APP_PASSWORD_HASH. The password is read from stdin so it stays out of shell history.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl.question("Choose the TradeVisor owner password (min 12 chars): ", (password) => {
  rl.close();
  if (password.length < 12) {
    console.error("Password must be at least 12 characters.");
    process.exit(1);
  }
  console.log("\nAdd this line to your .env:\n");
  console.log(`APP_PASSWORD_HASH=${hashPassword(password)}`);
});
