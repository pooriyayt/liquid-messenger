<?php
if (!file_exists(__DIR__ . '/includes/config.php') || (!file_exists(__DIR__ . '/installed.lock') && !file_exists(__DIR__ . '/storage/installed.lock'))) {
    if (file_exists(__DIR__ . '/install.php')) {
        header('Location: install.php');
        exit;
    }
}
require_once __DIR__ . '/includes/config.php';
require_once __DIR__ . '/includes/auth.php';

$isLoggedIn = Auth::isLoggedIn();
$cspNonceAttr = htmlspecialchars($cspNonce ?? '', ENT_QUOTES, 'UTF-8');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Liquid Chat — Private messaging on your server</title>
    <meta name="description" content="Liquid Chat is a self-hosted messenger with the Web A interface: folders, stories, voice notes, reactions, and wallpapers on your own PHP and MySQL server.">
    <meta name="theme-color" content="#6ea9d4">
    <script nonce="<?php echo $cspNonceAttr; ?>">
      (function () {
        try {
          var saved = localStorage.getItem('lc_public_mode');
          var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
          document.documentElement.setAttribute('data-lc-mode', dark ? 'dark' : 'light');
        } catch (e) {}
      })();
    </script>
    <link rel="stylesheet" href="css/public.css?v=<?php echo file_exists(__DIR__ . '/css/public.css') ? filemtime(__DIR__ . '/css/public.css') : 1; ?>">
    <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
    <link rel="alternate icon" href="favicon.ico">
    <?php include 'includes/pwa_head.php'; ?>
</head>
<body>
    <div class="lc-shell">
        <header class="lc-nav">
            <a class="lc-brand" href="./">
                <span class="lc-brand-mark"><img src="assets/logo.svg" alt=""></span>
                <span>Liquid Chat</span>
            </a>
            <nav class="lc-nav-actions" aria-label="Primary">
                <button type="button" class="lc-icon-btn" data-theme-toggle aria-label="Toggle color mode" aria-pressed="false">
                    <span aria-hidden="true">◐</span>
                    <span data-theme-label>Theme</span>
                </button>
                <?php if ($isLoggedIn): ?>
                    <a href="chat" class="lc-btn lc-btn-primary lc-btn-sm">Open chats</a>
                <?php else: ?>
                    <a href="login" class="lc-btn lc-btn-ghost lc-btn-sm">Sign in</a>
                    <a href="register" class="lc-btn lc-btn-primary lc-btn-sm">Get started</a>
                <?php endif; ?>
            </nav>
        </header>

        <main class="lc-hero">
            <section class="lc-hero-copy-wrap">
                <div class="lc-kicker"><i aria-hidden="true"></i> Web A · self-hosted</div>
                <h1 class="lc-hero-title">Chats that feel like home, on a server you own.</h1>
                <p class="lc-hero-copy">
                    Liquid Chat is the Web A messenger with folders, stories, voice notes, reactions, and wallpapers.
                    No phone number, no third-party trackers, and storage that stays on your PHP and MySQL host.
                </p>
                <div class="lc-hero-cta">
                    <?php if ($isLoggedIn): ?>
                        <a href="chat" class="lc-btn lc-btn-primary">Continue to chats</a>
                    <?php else: ?>
                        <a href="register" class="lc-btn lc-btn-primary">Create account</a>
                        <a href="login" class="lc-btn lc-btn-soft">Sign in</a>
                    <?php endif; ?>
                </div>
            </section>

            <section class="lc-window" aria-label="Liquid Chat Web A preview">
                <aside class="lc-folders" aria-hidden="true">
                    <div class="lc-folder is-active"><b>☰</b>All</div>
                    <div class="lc-folder"><b>☺</b>You</div>
                    <div class="lc-folder"><b>▣</b>Work</div>
                    <div class="lc-folder"><b>★</b>Saved</div>
                </aside>
                <aside class="lc-chats" aria-hidden="true">
                    <div class="lc-chats-head"><strong>Chats</strong></div>
                    <div class="lc-search">Search</div>
                    <div class="lc-chat-row is-active">
                        <div class="lc-peer lc-peer-5">LC</div>
                        <div>
                            <div class="lc-chat-name">Liquid Core</div>
                            <div class="lc-chat-preview">Voice note · 0:12</div>
                        </div>
                        <div class="lc-chat-time">09:44</div>
                    </div>
                    <div class="lc-chat-row">
                        <div class="lc-peer lc-peer-3">NA</div>
                        <div>
                            <div class="lc-chat-name">Nika A.</div>
                            <div class="lc-chat-preview">Wallpaper looks mint today</div>
                        </div>
                        <div class="lc-chat-time">09:31</div>
                    </div>
                    <div class="lc-chat-row">
                        <div class="lc-peer lc-peer-2">ST</div>
                        <div>
                            <div class="lc-chat-name">Studio</div>
                            <div class="lc-chat-preview">Story uploaded</div>
                        </div>
                        <div class="lc-chat-time">Yesterday</div>
                    </div>
                    <div class="lc-chat-row">
                        <div class="lc-peer lc-peer-0">PR</div>
                        <div>
                            <div class="lc-chat-name">Product</div>
                            <div class="lc-chat-preview">Pinned: launch notes</div>
                        </div>
                        <div class="lc-chat-time">Mon</div>
                    </div>
                </aside>
                <div class="lc-thread">
                    <div class="lc-thread-head">
                        <div class="lc-peer lc-peer-5">LC</div>
                        <div>
                            <div class="lc-thread-name">Liquid Core</div>
                            <div class="lc-thread-status">online</div>
                        </div>
                    </div>
                    <div class="lc-thread-body">
                        <div class="lc-bubble lc-bubble-in">
                            Did the local speech pack finish installing?
                            <time>09:42</time>
                        </div>
                        <div class="lc-bubble lc-bubble-out">
                            Yes. TinyASR runs in the browser, and the transcript stays on this device.
                            <time>09:43 ✓✓</time>
                        </div>
                        <div class="lc-bubble lc-bubble-in">
                            And reactions still stick after refresh?
                            <span class="lc-react">🔥 2</span>
                            <time>09:44</time>
                        </div>
                        <div class="lc-bubble lc-bubble-out">
                            They do. Folders, wallpapers, and saved music too.
                            <time>09:44 ✓✓</time>
                        </div>
                    </div>
                    <div class="lc-composer">
                        <span>Message</span>
                        <span class="lc-send" aria-hidden="true">➤</span>
                    </div>
                </div>
            </section>
        </main>

        <section class="lc-features" aria-label="What you get">
            <article class="lc-feature">
                <div class="lc-feature-icon" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                </div>
                <h3>Username accounts</h3>
                <p>Create an account with a username and email. Last seen, photo, and bio stay under your control.</p>
            </article>
            <article class="lc-feature">
                <div class="lc-feature-icon" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
                </div>
                <h3>Voice, stories, music</h3>
                <p>Send voice and video notes, post stories, save profile music, and transcribe speech locally with TinyASR.</p>
            </article>
            <article class="lc-feature">
                <div class="lc-feature-icon" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                </div>
                <h3>Groups and channels</h3>
                <p>Folders, join requests, slow mode, custom wallpapers, and reactions that stay in sync across devices.</p>
            </article>
        </section>

        <footer class="lc-footer">
            <span>&copy; <?php echo date('Y'); ?> Liquid Chat</span>
            <div class="lc-footer-links">
                <a href="login">Sign in</a>
                <a href="register">Create account</a>
            </div>
        </footer>
    </div>
    <script src="js/public.js?v=<?php echo file_exists(__DIR__ . '/js/public.js') ? filemtime(__DIR__ . '/js/public.js') : 1; ?>"></script>
</body>
</html>
