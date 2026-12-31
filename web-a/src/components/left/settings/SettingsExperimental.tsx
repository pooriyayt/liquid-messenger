import { memo } from '../../../lib/teact/teact';
import { getActions, withGlobal } from '../../../global';

import { DEBUG_LOG_FILENAME } from '../../../config';
import { selectSharedSettings } from '../../../global/selectors/sharedState';
import { IS_WAVE_TRANSFORM_SUPPORTED } from '../../../util/browser/windowEnvironment';
import { getNearestNewYear } from '../../../util/dates/holidaySeason';
import { getDebugLogs } from '../../../util/debugConsole';
import download from '../../../util/download';
import { getServerDate } from '../../../util/serverTime';

import useHistoryBack from '../../../hooks/useHistoryBack';
import useLang from '../../../hooks/useLang';
import useLastCallback from '../../../hooks/useLastCallback';

import Island from '../../gili/layout/Island';
import Row, { RowDividerInset, RowIcon } from '../../gili/layout/Row';
import Checkbox from '../../ui/Checkbox';

type OwnProps = {
  isActive?: boolean;
  onReset: () => void;
};

type StateProps = {
  shouldCollectDebugLogs?: boolean;
  shouldDebugExportedSenders?: boolean;
  shouldRequireWidgetClick?: boolean;
  shouldForceSnow?: boolean;
};

const SettingsExperimental = ({
  isActive,
  shouldCollectDebugLogs,
  shouldDebugExportedSenders,
  shouldRequireWidgetClick,
  shouldForceSnow,
  onReset,
}: OwnProps & StateProps) => {
  const {
    requestConfetti, requestNewYear, setSharedSettingOption, requestWave,
  } = getActions();

  const lang = useLang();


  useHistoryBack({
    isActive,
    onBack: onReset,
  });

  const handleDownloadLog = useLastCallback(() => {
    const file = new File([getDebugLogs()], DEBUG_LOG_FILENAME, { type: 'text/plain' });
    const url = URL.createObjectURL(file);
    download(url, DEBUG_LOG_FILENAME);
  });

  const handleRequestWave = useLastCallback((e: React.MouseEvent<HTMLElement, MouseEvent>) => {
    requestWave({ startX: e.clientX, startY: e.clientY });
  });

  const handleRequestConfetti = useLastCallback(() => {
    requestConfetti({ withStars: true });
  });

  const handleRequestNewYear = useLastCallback(() => {
    requestNewYear({ year: getNearestNewYear(getServerDate()) });
  });

  return (
    <div className="settings-content custom-scroll">
      <Island>
        <section className="lc-engine" dir={lang.isRtl ? 'rtl' : 'ltr'}>
          <h3>{lang.rawCode === 'fa' ? 'موتور برنامه' : 'Engine'}</h3>
          {[
            ['Shared Connection', 'All chat tabs share one connection and cache', 'اتصال مشترک', 'تب‌های گفتگو از یک اتصال و حافظهٔ کش مشترک استفاده می‌کنند.', typeof SharedWorker !== 'undefined' || Boolean(navigator.locks && typeof BroadcastChannel !== 'undefined')],
            ['Network in Background', 'Sync events in a background worker', 'شبکه در پس‌زمینه', 'دریافت رویدادها در پردازشگر پس‌زمینه', typeof Worker !== 'undefined'],
            ['Service Worker', 'Streaming, downloads and notifications', 'سرویس ورکر', 'پخش رسانه، دانلود و اعلان‌ها', Boolean(navigator.serviceWorker?.controller)],
            ['Stickers in Background', 'Decode animations off the main thread', 'استیکر در پس‌زمینه', 'پردازش انیمیشن‌ها خارج از رشتهٔ اصلی', typeof Worker !== 'undefined'],
            ['Free Media Memory', 'Release unused photos and videos', 'آزادسازی حافظهٔ رسانه', 'آزادسازی حافظهٔ عکس‌ها و ویدیوهای بدون استفاده', true],
          ].map(([name, desc, fa, detail, enabled]) => (
            <div key={String(name)}>
              <span>{lang.rawCode === 'fa' ? fa : name}
                <small>{!enabled ? (lang.rawCode === 'fa' ? 'در این مرورگر فعال نیست' : 'Unavailable in this browser')
                  : lang.rawCode === 'fa' ? detail : desc}</small>
              </span>
              <i role="switch" aria-label={String(name)} aria-checked={Boolean(enabled)} aria-disabled="true" />
            </div>
          ))}
        </section>
      </Island>
      <Island>
        <Row
          before={<RowIcon name="animations" />}
          title={lang('LaunchConfetti')}
          dividerInset={RowDividerInset.IconRegular}
          onClick={handleRequestConfetti}
        />
        <Row
          before={<RowIcon name="story-expired" />}
          title={lang('SettingsStartWave')}
          dividerInset={RowDividerInset.IconRegular}
          onClick={handleRequestWave}
          disabled={!IS_WAVE_TRANSFORM_SUPPORTED}
        />
        <Row
          before={<RowIcon name="gift" />}
          title={lang('SettingsLaunchNewYear')}
          dividerInset={RowDividerInset.IconRegular}
          onClick={handleRequestNewYear}
        />
      </Island>
      <Island>
        <Checkbox
          label={lang('SettingsForceSnow')}
          checked={Boolean(shouldForceSnow)}
          onCheck={() => setSharedSettingOption({ shouldForceSnow: !shouldForceSnow })}
        />
      </Island>
      <Island>
        <Checkbox
          label={lang('SettingsWidgetsOnClick')}
          checked={Boolean(shouldRequireWidgetClick)}
          onCheck={() => setSharedSettingOption({ shouldRequireWidgetClick: !shouldRequireWidgetClick })}
        />
      </Island>
      <Island>
        <Checkbox
          label={lang('DebugMenuEnableLogs')}
          checked={Boolean(shouldCollectDebugLogs)}
          onCheck={() => setSharedSettingOption({ shouldCollectDebugLogs: !shouldCollectDebugLogs })}
        />
        <Checkbox
          label={lang('DebugExportedSenders')}
          checked={Boolean(shouldDebugExportedSenders)}
          onCheck={() => setSharedSettingOption({ shouldDebugExportedSenders: !shouldDebugExportedSenders })}
        />
        <Row
          before={<RowIcon name="bug" />}
          title={lang('DebugDownloadLog')}
          dividerInset={RowDividerInset.IconRegular}
          onClick={handleDownloadLog}
        />
      </Island>
    </div>
  );
};

export default memo(withGlobal(
  (global): Complete<StateProps> => {
    const {
      shouldCollectDebugLogs,
      shouldDebugExportedSenders,
      shouldRequireWidgetClick,
      shouldForceSnow,
    } = selectSharedSettings(global);

    return {
      shouldCollectDebugLogs,
      shouldDebugExportedSenders,
      shouldRequireWidgetClick,
      shouldForceSnow,
    };
  },
)(SettingsExperimental));
