import type { Transition } from "motion/react";

/** One timing family, so everything that moves together feels like one object. */
export const settle: Transition = { type: "spring", visualDuration: 0.42, bounce: 0.14 };
export const glide: Transition = { type: "spring", visualDuration: 0.26, bounce: 0.18 };
export const leave: Transition = { duration: 0.13, ease: "easeOut" };
