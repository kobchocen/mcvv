import { loadNavbarAccount } from "@/lib/account/navbar-account";

import { McvvNavbar, type McvvNavbarProps } from "./mcvv-navbar";

export async function McvvPublicNavbar({
  content,
  className,
  variant,
}: Omit<McvvNavbarProps, "account">) {
  return (
    <McvvNavbar
      content={content}
      className={className}
      variant={variant}
      account={await loadNavbarAccount()}
    />
  );
}
