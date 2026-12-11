import { createDefine } from "fresh";

export interface State {
  shared?: string;
  user?: {
    id: number;
    email: string;
    role: "user" | "manager" | "admin";
  };
}

export const define = createDefine<State>();
