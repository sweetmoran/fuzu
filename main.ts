import { App, staticFiles } from "fresh";
import { define, type State } from "@/fresh_define.ts";
import "./utils/etl.ts";

export const app = new App<State>();

app.use(staticFiles());

app.use(async (ctx) => {
  ctx.state.shared = "hisafx";
  return await ctx.next();
});

app.fsRoutes();

