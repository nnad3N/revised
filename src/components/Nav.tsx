import { omit } from "solid-js";
import type { JSX } from "@solidjs/web";
import { resetAllLenses, scrollToStoryLine } from "../state";

type NavProps = {
  class?: string;
};

const NavLink = (props: JSX.AnchorHTMLAttributes<HTMLAnchorElement>) => {
  const rest = omit(props, "class");

  return (
    <a
      class={[
        "transition-colors duration-300 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black",
        props.class,
      ]}
      {...rest}
    />
  );
};

export const Nav = (props: NavProps) => (
  <nav
    class={[
      "flex h-15 items-center justify-start gap-5 bg-linear-to-b from-paper from-75% to-transparent text-sm text-light-tx-2 max-lg:px-5",
      props.class,
    ]}
  >
    <NavLink
      href="#one"
      onClick={(event) => {
        event.preventDefault();
        resetAllLenses();
        scrollToStoryLine("one");
      }}
    >
      restart
    </NavLink>
    <NavLink
      href="#ten"
      onClick={(event) => {
        event.preventDefault();
        scrollToStoryLine("ten");
      }}
    >
      contact
    </NavLink>
    <NavLink
      target="_blank"
      rel="noopener noreferrer"
      href="https://www.linkedin.com/in/damian-struk/"
    >
      linkedin
    </NavLink>
  </nav>
);
