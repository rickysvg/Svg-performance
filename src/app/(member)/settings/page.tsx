import { redirect } from "next/navigation";

/** Settings is Profile. A real page so a prefetch of /settings is not a 404. */
export default function SettingsAlias() {
  redirect("/profile");
}
