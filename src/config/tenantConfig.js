const VALID_EDITIONS = ['staff', 'parent', 'all'];

export function getAppEdition() {
    const raw = String(import.meta.env?.VITE_APP_EDITION || 'all').trim().toLowerCase();
    return VALID_EDITIONS.includes(raw) ? raw : 'all';
}

export function isParentEdition() {
    return getAppEdition() === 'parent';
}

export function isStaffEdition() {
    return getAppEdition() === 'staff';
}

export const TENANT_CONFIG = {
    APP_NAME: import.meta.env?.VITE_APP_NAME || 'مدرسة كينونيا للشمامسة والألحان',
    CHURCH_NAME: import.meta.env?.VITE_CHURCH_NAME || 'كنيسة مارجرجس والأنبا باخوميوس — العصافرة',
    BISHOP: import.meta.env?.VITE_BISHOP_NAME || 'إيبارشية الإسكندرية',
    PRIESTS: import.meta.env?.VITE_PRIESTS ? import.meta.env.VITE_PRIESTS.split(',') : ['الآباء الكهنة'],
    DEFAULT_KHEDMA_LOGO: '/logo.png?v=3',
    DEFAULT_OSRA_LOGO: '',
    PARENT_APP_URL: import.meta.env?.VITE_PARENT_APP_URL || '',
    APK_DOWNLOAD_LINK: import.meta.env?.VITE_APK_DOWNLOAD_LINK || 'https://example.com/download-app',
    MASTER_VIEW_NAME: 'كل الفصول',
    QR_INVALID_MESSAGE: 'بطاقة غير صالحة'
};

export function getEditionConfig(editionOverride = null) {
    const edition = VALID_EDITIONS.includes(editionOverride) ? editionOverride : getAppEdition();
    const map = {
        staff: {
            id: 'staff',
            name: 'مدرسة كينونيا • الإدارة والخدام',
            shortName: 'كينونيا - الخدام',
            subtitle: 'الأب الكاهن • أمين الخدمة • خدام الفصول',
            themeColor: '#1B2A59',
            iconBase: '/editions/staff',
            logoUrl: '/editions/staff/logo.png?v=3'
        },
        parent: {
            id: 'parent',
            name: 'مدرسة كينونيا • ولي الأمر',
            shortName: 'كينونيا - ولي الأمر',
            subtitle: 'متابعة حضور الأبناء والقداسات ونتائج الامتحانات',
            themeColor: '#0284C7',
            iconBase: '/editions/parent',
            logoUrl: '/editions/parent/logo.png?v=3'
        },
        all: {
            id: 'all',
            name: TENANT_CONFIG.APP_NAME,
            shortName: 'كينونيا',
            subtitle: TENANT_CONFIG.CHURCH_NAME,
            themeColor: '#1B2A59',
            iconBase: '',
            logoUrl: '/logo.png?v=3'
        }
    };
    return map[edition] || map.all;
}

export function getActiveLogoUrl(editionOverride = null) {
    return getEditionConfig(editionOverride).logoUrl;
}
