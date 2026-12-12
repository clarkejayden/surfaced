/** Print the sample dashboard JSON (made-up business): npm run sample */
import { sampleDashboard } from "../src/fixtures/sample-dashboard.js";
import { loadPrompts } from "../src/shared/prompts.js";

console.log(JSON.stringify(sampleDashboard(await loadPrompts()), null, 2));
