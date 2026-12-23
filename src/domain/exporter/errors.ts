import { withoutNotices } from "./processOutput";

/** What the main button on the problem page does. */
export type Recovery =
  | "source"
  | "range"
  | "person"
  | "password"
  | "folder"
  | "space"
  | "photos"
  | "tool"
  | "retry";

/**
 * A problem explained for someone who has never seen a computer error. Each step is one small
 * thing to do, and words in “curly quotes” are buttons or labels they can find on a screen.
 */
export interface FriendlyError {
  title: string;
  explanation: string;
  steps: string[];
  /** Used instead of `steps` on a Mac, where the cause is usually a privacy setting. */
  macSteps?: string[];
  recovery: Recovery;
  rawDetails?: string;
}

const otherDates = [
  "Press “Change the dates” and pick other days, or “Everything”.",
  "Looking for new messages? A backup stops on the day it was made. Press “How to make a new backup”.",
];

const checkTheBackup: Pick<FriendlyError, "steps" | "recovery"> = {
  steps: [
    "Press “Choose a backup”. Is the right phone picked? If not, pick it.",
    "Looking for new messages? A backup stops on the day it was made. Press “How to make a new backup”.",
  ],
  recovery: "source",
};

/** Also used when the export tool finishes happily without finding a single conversation. */
export const nothingMatched: FriendlyError = {
  title: "No messages in these dates",
  explanation: "The backup opened fine, but it has no messages on the days you chose.",
  steps: otherDates,
  recovery: "range",
};

const noBusinessTexts: FriendlyError = {
  title: "No business texts in these dates",
  explanation:
    "The backup opened fine, but it has no texts from businesses, like your bank, on the days you chose. Spenlio files leave out people and plain phone numbers.",
  steps: otherDates,
  recovery: "range",
};

/** Wider dates can't help someone who already asked for everything. */
export function forAllDates(error: FriendlyError): FriendlyError {
  switch (error.title) {
    case nothingMatched.title:
      return {
        ...error,
        ...checkTheBackup,
        title: "No messages to save",
        explanation: "The backup opened fine, but there are no messages in it.",
      };
    case noBusinessTexts.title:
      return {
        ...error,
        ...checkTheBackup,
        title: "No business texts in this backup",
        explanation:
          "The backup opened fine, but it has no texts from businesses, like your bank. Spenlio files leave out people and plain phone numbers.",
      };
    default:
      return error;
  }
}

const blockedTool: FriendlyError = {
  title: "This computer blocked the export tool",
  explanation:
    "The app has a small helper program, but it wasn't allowed to run. Antivirus programs sometimes do that with new apps.",
  steps: [
    "Press “Try again”. Often that's enough.",
    "Still blocked? Ask whoever looks after this computer to allow “imessage-exporter” in the antivirus program.",
  ],
  recovery: "retry",
};

/** The small helper program couldn't be fetched, or doesn't exist for this kind of computer. */
export function toolProblem(cause: unknown, downloadable: boolean): FriendlyError {
  const rawDetails = cause instanceof Error ? cause.message : String(cause);
  if (!downloadable) {
    return {
      title: "This computer needs its own export tool",
      explanation:
        "Web pages, plain text and the full spreadsheet use a small helper program, and there isn't a ready-made one for this kind of computer.",
      steps: [
        "Already have imessage-exporter? Press “Open Export tool”, then “Choose file”.",
        "If not, go back to Format and pick a Spenlio CSV. It doesn't need the helper.",
      ],
      recovery: "tool",
      rawDetails,
    };
  }

  // The backend's words when the download arrived but the program would not run.
  if (/could not be verified|virus/iu.test(rawDetails)) {
    return { ...blockedTool, rawDetails };
  }

  return {
    title: "The export tool couldn't be downloaded",
    explanation:
      "Web pages, plain text and the full spreadsheet use a small free helper program. The app downloads it from GitHub the first time.",
    steps: [
      "Check that this computer is online. Opening any website is a quick test.",
      "Press “Try again”.",
      "Still stuck at school or work? GitHub may be blocked there, so try again at home.",
    ],
    recovery: "retry",
    rawDetails,
  };
}

export function folderProblem(rawDetails: string): FriendlyError {
  return {
    title: "Files can't be saved in that folder",
    explanation: "This computer doesn't let the app put files there.",
    steps: [
      "Were you saving to a USB drive? Check that it's plugged in.",
      "Press “Choose another folder”. Open Downloads, make a new folder there and pick it.",
    ],
    recovery: "folder",
    rawDetails,
  };
}

type ErrorRule = { pattern: RegExp; error: Omit<FriendlyError, "rawDetails"> };

const rules: ErrorRule[] = [
  {
    pattern: /could not start the export tool/i,
    error: blockedTool,
  },
  {
    pattern: /no named business-sender/i,
    error: noBusinessTexts,
  },
  {
    pattern: /no text transcript files were found/i,
    error: nothingMatched,
  },
  {
    pattern: /does not match any participants/i,
    error: {
      title: "Nobody by that name",
      explanation: "The backup opened fine, but no conversation has the name or number you typed.",
      steps: [
        "Press “Change the name”.",
        "Check the spelling, or type their phone number instead.",
      ],
      recovery: "person",
    },
  },
  {
    pattern: /contains existing .* export data/i,
    error: {
      title: "That folder already has an export in it",
      explanation: "Nothing was changed, so the earlier export is safe.",
      steps: ["Press “Try again”. The new export gets a folder of its own, next to the old one."],
      recovery: "retry",
    },
  },
  {
    pattern: /open in another program|being used by another process|os error 32\b/i,
    error: {
      title: "The old file is still open",
      explanation:
        "The app can't replace a file while Excel or another program is using it. The old file is safe.",
      steps: ["Close the spreadsheet, or whichever program has the file open.", "Press “Try again”."],
      recovery: "retry",
    },
  },
  {
    pattern: /operation not permitted|full disk access|permission denied|access is denied/i,
    error: {
      title: "The app wasn't allowed to open a file",
      explanation: "This computer blocked the backup, or the folder you're saving to.",
      steps: [
        "Close iTunes, Apple Devices and anything else that may be using the backup.",
        "Press “Try again”.",
        "No luck? Press “Go back”, then “Change”. Open Downloads, make a new folder there and pick it.",
      ],
      macSteps: [
        "Open System Settings, then “Privacy & Security”, then “Full Disk Access”.",
        "Turn it on for this app. You may need the Mac's password.",
        "Close this app, open it again and save once more.",
      ],
      recovery: "retry",
    },
  },
  {
    pattern: /encrypted.*backup|password|decrypt|decryption|unlock/i,
    error: {
      title: "That password didn't open the backup",
      explanation:
        "Nothing is broken, and nothing was saved. This password was made up for the backup, so it can be different from the phone's passcode.",
      steps: [
        "Press “Enter the password again”.",
        "Press the eye beside the box to see what you type. Capital letters matter.",
        "Try older passwords too, or ask whoever set up the backup.",
      ],
      recovery: "password",
    },
  },
  {
    pattern: /no such file|cannot find|not found|chat\.db|manifest/i,
    error: {
      title: "The backup couldn't be read",
      explanation: "It may have been moved or deleted, or the phone is still copying to it.",
      steps: [
        "Is the phone still backing up? Wait until it has finished.",
        "Is the backup on a USB drive? Plug it in.",
        "Press “Choose a backup” and pick it again.",
        "Is it gone? Press “How to make a new backup”.",
      ],
      recovery: "source",
    },
  },
  {
    pattern: /not enough free disk|not enough space|disk space|insufficient space|disk full|no space left|os error (28|112)\b/i,
    error: {
      title: "There isn't enough free space",
      explanation: "The drive you're saving to is too full for these messages.",
      steps: [
        "Have a USB drive? Plug it in, press “Choose another folder” and pick the drive.",
      ],
      recovery: "space",
    },
  },
  {
    pattern: /imagemagick|ffmpeg|convert/i,
    error: {
      title: "Some photos couldn't be converted",
      explanation: "Changing photos so they open anywhere needs a program this computer doesn't have.",
      steps: [
        "Press “Keep photos as they are”. The app tries again straight away.",
        "All your photos are still saved, but some may only open on Apple devices.",
      ],
      recovery: "photos",
    },
  },
];

/** How imessage-exporter starts the message that ended the run. */
const fatal = /^\s*(unable to export|invalid configuration|invalid command line options):/gimu;

export function translateExporterError(output: string): FriendlyError {
  const details = withoutNotices(output) || output.trim();
  // Photos that could not be copied are mentioned along the way and explain nothing.
  const reason = details.slice([...details.matchAll(fatal)].at(-1)?.index ?? 0);
  const rule = rules.find(({ pattern }) => pattern.test(reason));

  return {
    ...(rule?.error ?? {
      title: "The export stopped early",
      explanation:
        "Something went wrong that this app doesn't recognise. Your phone and your backup haven't changed.",
      steps: [
        "Press “Try again”. Often that's enough.",
        "If it happens again, close this app, open it and try once more.",
        "Still stuck? Press “Copy details” and send them to someone who can help.",
      ],
      recovery: "retry",
    }),
    rawDetails: details || undefined,
  };
}
