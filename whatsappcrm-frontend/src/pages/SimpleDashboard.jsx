import React, { lazy, Suspense } from 'react';
import useAppStore, { normalizeRoleKey } from '../store/useStore';
import RouteLoading from '../components/ui/RouteLoading';

const SuperAdminDashboard = lazy(() => import('./SuperAdminDashboard'));
const CustomerAdminDashboard = lazy(() => import('./CustomerAdminDashboard'));
const AgentDashboard = lazy(() => import('./AgentDashboard'));

const SimpleDashboard = () => {
    const { role } = useAppStore();
    const roleKey = normalizeRoleKey(role);

    let DashboardPage = AgentDashboard;
    if (roleKey === 'SUPER_ADMIN') {
        DashboardPage = SuperAdminDashboard;
    } else if (roleKey === 'ADMIN' || roleKey === 'CUSTOMER_ADMIN') {
        DashboardPage = CustomerAdminDashboard;
    }

    return (
        <Suspense fallback={<RouteLoading />}>
            <DashboardPage />
        </Suspense>
    );
};

export default SimpleDashboard;
