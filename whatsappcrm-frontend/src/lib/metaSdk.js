const META_APP_ID = String(import.meta.env.VITE_META_APP_ID || '').trim();
const META_EMBEDDED_SIGNUP_CONFIG_ID = String(
    import.meta.env.VITE_META_EMBEDDED_SIGNUP_CONFIG_ID || ''
).trim();
const META_GRAPH_VERSION = String(import.meta.env.VITE_META_GRAPH_API_VERSION || 'v21.0').trim();

let sdkPromise = null;

export function isMetaEmbeddedSignupConfigured() {
    return Boolean(META_APP_ID && META_EMBEDDED_SIGNUP_CONFIG_ID);
}

export function isMetaAppConfigured() {
    return Boolean(META_APP_ID);
}

export function loadMetaSdk(overrideAppId = '', overrideGraphVersion = '') {
    const appId = String(overrideAppId || META_APP_ID || '').trim();
    const graphVersion = String(overrideGraphVersion || META_GRAPH_VERSION || 'v21.0').trim();
    if (!appId) {
        return Promise.reject(
            new Error('Central Meta App ID (VITE_META_APP_ID) is not configured yet.')
        );
    }
    if (typeof window === 'undefined') {
        return Promise.reject(new Error('Meta SDK can only be loaded in a browser.'));
    }
    if (window.FB) {
        window.FB.init({
            appId,
            autoLogAppEvents: true,
            xfbml: true,
            version: graphVersion,
        });
        return Promise.resolve(window.FB);
    }
    if (sdkPromise) return sdkPromise;

    sdkPromise = new Promise((resolve, reject) => {
        window.fbAsyncInit = () => {
            window.FB.init({
                appId,
                autoLogAppEvents: true,
                xfbml: true,
                version: graphVersion,
            });
            resolve(window.FB);
        };
        const existing = document.getElementById('facebook-jssdk');
        if (existing) return;
        const js = document.createElement('script');
        js.id = 'facebook-jssdk';
        js.src = 'https://connect.facebook.net/en_US/sdk.js';
        js.async = true;
        js.defer = true;
        js.onerror = () => {
            sdkPromise = null;
            reject(new Error('Failed to load Meta Facebook SDK script.'));
        };
        document.body.appendChild(js);
    });

    return sdkPromise;
}

export async function launchWhatsAppEmbeddedSignup(options = {}) {
    const configId = String(options?.configId || META_EMBEDDED_SIGNUP_CONFIG_ID || '').trim();
    if (!configId) {
        throw new Error(
            'Meta Embedded Signup Config ID (VITE_META_EMBEDDED_SIGNUP_CONFIG_ID) is not configured yet.'
        );
    }
    const FB = await loadMetaSdk(options?.appId, options?.graphApiVersion);

    return new Promise((resolve, reject) => {
        let sessionInfo = {};
        let onboardingEvent = undefined;
        let signupError = null;
        let signupCancelled = false;

        const onMessage = (event) => {
            if (!String(event.origin || '').endsWith('facebook.com')) return;
            try {
                const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
                if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;

                if (
                    data?.event === 'FINISH' ||
                    data?.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
                ) {
                    onboardingEvent = data.event;
                    const nextInfo = {};
                    if (data?.data?.waba_id) nextInfo.wabaId = String(data.data.waba_id);
                    if (data?.data?.phone_number_id) {
                        nextInfo.phoneNumberId = String(data.data.phone_number_id);
                    }
                    if (data?.data?.business_id) {
                        nextInfo.businessPortfolioId = String(data.data.business_id);
                    }
                    sessionInfo = nextInfo;
                } else if (data?.event === 'CANCEL') {
                    signupCancelled = true;
                } else if (data?.event === 'ERROR') {
                    signupError =
                        data?.data?.error_message ||
                        'Meta Embedded Signup reported an onboarding error.';
                }
            } catch {
                // Ignore unrelated cross-window messages
            }
        };

        window.addEventListener('message', onMessage);

        FB.login(
            (response) => {
                window.removeEventListener('message', onMessage);
                const code = response?.authResponse?.code;
                if (!code) {
                    if (signupError) {
                        reject(new Error(signupError));
                        return;
                    }
                    if (signupCancelled) {
                        reject(new Error('Meta Embedded Signup was cancelled before completion.'));
                        return;
                    }
                    reject(
                        new Error(
                            'Meta Embedded Signup was cancelled or did not return an authorization code.'
                        )
                    );
                    return;
                }
                resolve({
                    code,
                    ...sessionInfo,
                    ...(onboardingEvent ? { onboardingEvent } : {}),
                    ...(options?.state ? { state: options.state } : {}),
                });
            },
            {
                config_id: configId,
                response_type: 'code',
                override_default_response_type: true,
                extras: {
                    setup: {},
                    featureType: 'whatsapp_business_app_onboarding',
                    version: 'v4',
                    sessionInfoVersion: '3',
                },
            }
        );
    });
}

export async function launchMetaPagesLogin() {
    const FB = await loadMetaSdk();
    return new Promise((resolve, reject) => {
        FB.login(
            (response) => {
                const accessToken = response?.authResponse?.accessToken;
                const code = response?.authResponse?.code;
                if (!accessToken && !code) {
                    reject(new Error('Meta Page login was cancelled or did not grant permissions.'));
                    return;
                }
                resolve({ accessToken, code });
            },
            {
                scope: [
                    'pages_show_list',
                    'pages_read_engagement',
                    'leads_retrieval',
                    'pages_manage_metadata',
                    'instagram_basic',
                    'instagram_manage_comments',
                    'instagram_manage_messages',
                ].join(','),
            }
        );
    });
}

