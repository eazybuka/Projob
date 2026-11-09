import { useState, type ReactNode } from 'react';
import {
  Bell,
  ChevronDown,
  Compass,
  Copy,
  Download,
  Menu,
  MoreHorizontal,
  MoreVertical,
  PlusSquare,
  Share,
  WifiOff,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { isIPad, isIOSPlatform, safariMajorVersion, type InstallPlatform } from '@/lib/install-platform';

const APP_NAME = 'EazyBuka Provider';
const APP_ICON = '/icons/pwa-192x192.png';

interface InstallPromptSheetProps {
  open: boolean;
  platform: InstallPlatform;
  canInstallNatively: boolean;
  /** They turned down the browser's install dialog this visit. */
  declined?: boolean;
  onClose: () => void;
  onInstall: () => Promise<'accepted' | 'dismissed'>;
}

export function InstallPromptSheet({
  open,
  platform,
  canInstallNatively,
  declined = false,
  onClose,
  onInstall,
}: InstallPromptSheetProps) {
  const [isInstalling, setIsInstalling] = useState(false);
  const [desktopTab, setDesktopTab] = useState<'iphone' | 'android'>('iphone');
  const ipad = isIPad();
  // Safari 26 (iOS 26) tucks Share behind the "•••" button.
  const modernSafari = (safariMajorVersion() ?? 0) >= 26;
  const showToolbarPointer = platform === 'ios-safari' && !ipad && !canInstallNatively;

  const handleInstallClick = async () => {
    setIsInstalling(true);
    try {
      const outcome = await onInstall();
      if (outcome === 'accepted') {
        toast.success(`${APP_NAME} is installing. Open it from your home screen or app list.`);
      }
    } finally {
      setIsInstalling(false);
    }
  };

  let guide: ReactNode;
  if (canInstallNatively) {
    guide = null;
  } else if (platform === 'ios-safari') {
    guide = <IosSafariSteps ipad={ipad} modern={modernSafari} />;
  } else if (platform === 'ios-browser') {
    guide = <IosBrowserSteps />;
  } else if (platform === 'ios-in-app') {
    guide = <InAppBrowserSteps />;
  } else if (platform === 'android') {
    guide = <AndroidSteps declined={declined} />;
  } else {
    guide = (
      <div className="space-y-3">
        <p className="text-xs text-gray-600">
          Open <span className="font-semibold text-gray-900">{window.location.host}</span> on your
          phone, then follow these steps:
        </p>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 text-xs font-semibold">
          {(['iphone', 'android'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setDesktopTab(tab)}
              className={`rounded-lg py-1.5 transition-colors cursor-pointer ${
                desktopTab === tab ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500'
              }`}
            >
              {tab === 'iphone' ? 'iPhone' : 'Android'}
            </button>
          ))}
        </div>
        {desktopTab === 'iphone' ? <IosSafariSteps ipad={false} modern /> : <AndroidSteps />}
      </div>
    );
  }

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:mx-auto sm:max-w-md pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="pb-0">
          <div className="flex items-center gap-3 pr-6">
            <img
              src={APP_ICON}
              alt=""
              className="h-14 w-14 shrink-0 rounded-2xl shadow-md ring-1 ring-black/5"
            />
            <div className="min-w-0 text-left">
              <SheetTitle className="text-base font-bold text-gray-900">
                {isIOSPlatform(platform) ? `Add ${APP_NAME} to your Home Screen` : `Install the ${APP_NAME} app`}
              </SheetTitle>
              <SheetDescription className="text-xs">
                Free · No app store needed · Takes seconds
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="space-y-4 px-4">
          <ul className="grid grid-cols-3 gap-2 text-center text-[11px] font-medium text-gray-700">
            <Benefit icon={Zap} label="Opens in one tap, full screen" />
            <Benefit
              icon={Bell}
              label={isIOSPlatform(platform) ? 'Booking alerts on iPhone' : 'Instant booking alerts'}
            />
            <Benefit icon={WifiOff} label="Works on weak signal" />
          </ul>

          {isIOSPlatform(platform) && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
              On iPhone, notifications only work from the Home Screen app, so this is how you get
              booking and message alerts.
            </p>
          )}

          {guide}

          {canInstallNatively ? (
            <div className="space-y-2">
              <Button
                onClick={handleInstallClick}
                disabled={isInstalling}
                className="h-11 w-full rounded-xl bg-[#FFDB58] font-bold text-gray-950 hover:bg-amber-400"
              >
                <Download className="h-4 w-4" />
                {isInstalling ? 'Installing…' : 'Install app'}
              </Button>
              <Button variant="ghost" className="w-full text-gray-500" onClick={onClose} disabled={isInstalling}>
                Not now
              </Button>
            </div>
          ) : (
            <Button variant="outline" className="h-10 w-full rounded-xl" onClick={onClose}>
              Got it
            </Button>
          )}

          <p className="text-center text-[11px] text-gray-400">
            You can find this again under <span className="font-semibold">Install app</span> in the menu.
          </p>

          {showToolbarPointer && (
            <div
              aria-hidden
              className={`flex flex-col text-amber-600 ${modernSafari ? 'items-end pr-2' : 'items-center'}`}
            >
              <span className="text-[10px] font-semibold">
                {modernSafari ? '••• is just below' : 'Share is just below'}
              </span>
              <ChevronDown className="h-6 w-6 animate-bounce" />
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Benefit({ icon: Icon, label }: { icon: typeof Zap; label: string }) {
  return (
    <li className="flex flex-col items-center gap-1 rounded-xl bg-gray-50 px-1.5 py-2">
      <Icon className="h-4 w-4 text-amber-600" />
      <span className="leading-tight">{label}</span>
    </li>
  );
}

/** Looks like the button the person has to find on their own screen. */
function UiChip({ icon: Icon, label }: { icon?: typeof Zap; label?: string }) {
  return (
    <span className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-1.5 py-0.5 align-middle text-[11px] font-semibold text-[#007AFF] shadow-2xs">
      {Icon && <Icon className="h-3.5 w-3.5" />}
      {label}
    </span>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="space-y-2">{children}</ol>;
}

function Step({ n, children, hint }: { n: number; children: ReactNode; hint?: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 rounded-xl border border-gray-100 bg-gray-50 p-2.5 text-xs leading-relaxed text-gray-800">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FFDB58] text-[11px] font-bold text-gray-950">
        {n}
      </span>
      <div className="min-w-0">
        <div>{children}</div>
        {hint && <p className="mt-1 text-[11px] text-gray-500">{hint}</p>}
      </div>
    </li>
  );
}

function FinalStep({ n }: { n: number }) {
  return (
    <Step n={n} hint="If it asks you to sign in, use the same account.">
      Find the <span className="font-semibold">{APP_NAME}</span> icon on your Home Screen and open it from there
      from now on.
    </Step>
  );
}

function IosSafariSteps({ ipad, modern }: { ipad: boolean; modern: boolean }) {
  if (modern) {
    return (
      <Steps>
        <Step
          n={1}
          hint={
            <>
              See the <UiChip icon={Share} /> Share button instead? Tap it and skip to step 3.
            </>
          }
        >
          Tap <UiChip icon={MoreHorizontal} /> {ipad ? 'at the top right of Safari.' : 'at the bottom right, next to the address bar.'}
        </Step>
        <Step n={2}>
          Tap <UiChip icon={Share} label="Share" />.
        </Step>
        <Step n={3} hint="Not in the list? Swipe up or tap “View More” at the bottom.">
          Scroll down and tap <UiChip icon={PlusSquare} label="Add to Home Screen" />.
        </Step>
        <Step n={4}>
          Leave <span className="font-semibold">Open as Web App</span> switched on, then tap{' '}
          <UiChip label="Add" /> at the top right.
        </Step>
        <FinalStep n={5} />
      </Steps>
    );
  }

  return (
    <Steps>
      <Step
        n={1}
        hint={ipad ? undefined : 'No toolbar? Scroll up a little or tap the bottom of the screen to bring it back.'}
      >
        Tap the Share button <UiChip icon={Share} />{' '}
        {ipad ? 'at the top right of Safari.' : 'in the toolbar at the bottom of the screen.'}
      </Step>
      <Step n={2}>
        Scroll down and tap <UiChip icon={PlusSquare} label="Add to Home Screen" />.
      </Step>
      <Step n={3}>
        Tap <UiChip label="Add" /> at the top right.
      </Step>
      <FinalStep n={4} />
    </Steps>
  );
}

function IosBrowserSteps() {
  return (
    <div className="space-y-3">
      <Steps>
        <Step
          n={1}
          hint={
            <>
              In Firefox, tap <UiChip icon={Menu} /> first, then Share.
            </>
          }
        >
          Tap the Share button <UiChip icon={Share} /> in the address bar (top right in Chrome and Edge).
        </Step>
        <Step n={2} hint="Not in the list? Tap “More” or “View More”.">
          Tap <UiChip icon={PlusSquare} label="Add to Home Screen" />.
        </Step>
        <Step n={3}>
          Tap <UiChip label="Add" />.
        </Step>
        <FinalStep n={4} />
      </Steps>
      <CopyLinkButton label="Not working? Copy the link and open it in Safari" />
    </div>
  );
}

function InAppBrowserSteps() {
  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-gray-700">
        You opened this link inside another app (like Instagram, Facebook or TikTok). Its built-in
        browser can't add apps to your Home Screen, so open it in Safari first.
      </p>
      <Steps>
        <Step n={1}>
          Tap <UiChip icon={MoreHorizontal} /> or <UiChip icon={Compass} /> at the top or bottom of the screen.
        </Step>
        <Step n={2}>
          Choose <span className="font-semibold">Open in Safari</span> (or “Open in browser”).
        </Step>
        <Step n={3}>We'll show you the next steps there.</Step>
      </Steps>
      <CopyLinkButton label="Or copy the link and paste it into Safari" />
    </div>
  );
}

function AndroidSteps({ declined = false }: { declined?: boolean }) {
  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-gray-700">
        {declined
          ? "Changed your mind? You can still install it from Chrome's menu:"
          : <>Already installed? Open <span className="font-semibold">{APP_NAME}</span> from your home screen or app drawer. If not:</>}
      </p>
      <Steps>
        <Step n={1}>
          In Chrome, tap <UiChip icon={MoreVertical} /> at the top right.
        </Step>
        <Step n={2}>
          Tap <UiChip icon={Download} label="Install app" /> or <UiChip icon={PlusSquare} label="Add to Home screen" />.
        </Step>
        <Step
          n={3}
          hint={
            <>
              Samsung Internet: tap <UiChip icon={Menu} />, then Add page to → Home screen.
            </>
          }
        >
          Tap <UiChip label="Install" /> to confirm.
        </Step>
        <FinalStep n={4} />
      </Steps>
    </div>
  );
}

function CopyLinkButton({ label }: { label: string }) {
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      toast.success('Link copied. Paste it into Safari.');
    } catch (error) {
      console.error('Copy link failed:', error);
      toast.error(`Couldn't copy. Type ${window.location.host} into Safari instead.`);
    }
  };

  return (
    <Button variant="outline" className="h-10 w-full rounded-xl text-xs" onClick={handleCopy}>
      <Copy className="h-3.5 w-3.5" />
      {label}
    </Button>
  );
}
