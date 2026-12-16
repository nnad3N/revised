import type { JSX } from "@solidjs/web";
import { resetAllLenses, scrollToStoryLine } from "../state";
import styles from "./Nav.module.css";

type NavProps = {
  variant: "mobile" | "desktop";
};

const NavLink = (props: JSX.AnchorHTMLAttributes<HTMLAnchorElement>) => (
  <a class={styles.link} {...props} />
);

export const Nav = (props: NavProps) => (
  <nav class={styles.nav} data-variant={props.variant}>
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
