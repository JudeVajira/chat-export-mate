import { More } from "../ui/More";
import { Steps } from "../ui/Steps";
import { WebLink } from "../ui/WebLink";

/** Button names are the ones Apple uses in its own guide, https://support.apple.com/en-us/108967. */
export function BackupGuide({ onMac }: { onMac: boolean }) {
  return (
    <div className="guide">
      <Steps
        items={[
          onMac ? (
            "Open “Finder” on this Mac."
          ) : (
            <>
              Get the free{" "}
              <WebLink href="https://apps.microsoft.com/detail/9NP83LWLPZ9K">Apple Devices</WebLink>{" "}
              app from Microsoft and open it.
            </>
          ),
          "Connect the iPhone to this computer with its charging cable. If the phone asks, tap “Trust” and type its passcode.",
          `Click the iPhone in the list ${onMac ? "on the left" : "in Apple Devices"}, then “General”.`,
          "Choose “Back up all of the data on your iPhone to this computer”, then press “Back Up Now”.",
          "Look at the phone. If it wants the passcode again, type it.",
          "Leave the cable in until it's done. The first time can take an hour.",
          "Come back here. Your backup shows up by itself.",
        ]}
      />
      <p>
        Backups in iCloud can&apos;t be used.{" "}
        <WebLink href="https://support.apple.com/en-us/108967">See Apple&apos;s guide</WebLink>
      </p>
    </div>
  );
}

/**
 * Follows https://support.apple.com/en-us/108313. What the reset removes comes from
 * https://support.apple.com/guide/iphone/iphea1c2fe48/ios.
 */
export function PasswordHelp({ onMakeBackup }: { onMakeBackup: () => void }) {
  return (
    <More label="I don't know the password">
      <div className="guide">
        <p>
          Try the phone&apos;s passcode, the Apple Account password and old passwords first. If none
          of them work, nobody can open this backup, but you can make a new one.
        </p>
        <p>
          <strong>Ask the phone&apos;s owner before you start.</strong> Messages, photos and apps stay,
          but the phone forgets its Wi-Fi passwords, Apple Pay cards, wallpaper and Home Screen layout.
        </p>
        <Steps
          items={[
            "On the iPhone, open “Settings”, then “General”, then “Transfer or Reset iPhone”.",
            <>
              Tap <strong>Reset</strong>, then <strong>Reset All Settings</strong>. Never tap{" "}
              <strong>Erase All Content and Settings</strong>: that deletes everything on the phone.
            </>,
            "Come back here and press the button below.",
          ]}
        />
        <div className="step-actions">
          <button className="soft-button" onClick={onMakeBackup} type="button">
            How to make a new backup
          </button>
          <WebLink href="https://support.apple.com/en-us/108313">See Apple&apos;s guide</WebLink>
        </div>
      </div>
    </More>
  );
}

/** Windows can't show Apple's photo format by itself. Macs convert it without any help. */
export function PhotoHelp() {
  return (
    <More label="Make them open anywhere">
      <div className="guide">
        <Steps
          items={[
            <>
              Get the free program{" "}
              <WebLink href="https://imagemagick.org/download/#windows">ImageMagick</WebLink>. Under{" "}
              <strong>Recommended for 64-Bit Windows</strong>, click the file that ends in .exe.
            </>,
            "Open the file. If Windows asks for permission, press “Yes”.",
            "Choose “I accept the agreement”. Press “Next” until you see “Install”, press that, then “Finish”. Don't change any ticks.",
            "Close this app, open it again and save your messages again.",
            "Look in the new folder with today's date. Its photos open anywhere.",
          ]}
        />
      </div>
    </More>
  );
}
