import React from 'react';

const RouteLoading = () => (
    <div className="min-h-[35vh] flex items-center justify-center" role="status" aria-live="polite">
        <div className="flex items-center gap-3 text-sm font-semibold text-slate-500">
            <span className="h-5 w-5 rounded-full border-2 border-sky-200 border-t-sky-600 animate-spin" />
            Loading page...
        </div>
    </div>
);

export default RouteLoading;
