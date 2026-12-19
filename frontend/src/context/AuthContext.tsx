import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import {
  apiClient,
  getAccessToken,
  refreshAccessToken,
  setAccessToken,
  setActiveTenantId,
} from "../api/client";
import {
  getInstalledAppVersion,
  getOrCreateDeviceId,
  isNativeApp,
  nativeTokenStorage,
  repairSecureStorageIfNeeded,
} from "../native/bridge";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  phone_number?: string;
  is_platform_admin: boolean;
}

export interface BranchSummary {
  id: string;
  name: string;
  venue_profile?: string;
  is_active: boolean;
}

export interface TenantMembership {
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  role: string;
  is_active: boolean;
  branch_ids?: string[];
  permissions?: string[];
  business_type?: string;
  venue_profile?: string;
  uses_tables?: boolean;
  allows_room_service?: boolean;
}

export interface AuthContextType {
  user: UserProfile | null;
  memberships: TenantMembership[];
  activeTenant: TenantMembership | null;
  activeRole: string | null;
  branches?: BranchSummary[];
  activeBranch?: BranchSummary | null;
  activeBranchId?: string | null;
  permissions: string[];
  mustChangePassword: boolean;
  isLoading: boolean;
  login: (
    email: string,
    password: string,
    turnstileToken?: string
  ) => Promise<{ mustChangePassword: boolean; isPlatformAdmin: boolean; role?: string | null }>;
  logout: () => Promise<void>;
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>;
  selectTenant: (tenantId: string) => void;
  selectBranch?: (branchId: string) => void;
  refreshBranches?: () => Promise<void>;
  can: (permission: string) => boolean;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<TenantMembership[]>([]);
  const [activeTenant, setActiveTenant] = useState<TenantMembership | null>(null);
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [mustChangePassword, setMustChangePassword] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchProfile = useCallback(async () => {
    try {
      const response = await apiClient.get<{
        user: UserProfile & { must_change_password?: boolean };
        memberships: TenantMembership[];
        active_role?: string;
        permissions?: string[];
        must_change_password?: boolean;
      }>("/auth/me/");
      let data = response.data;
      setUser(data.user);
      setMemberships(data.memberships || []);
      setMustChangePassword(Boolean(data.must_change_password ?? data.user?.must_change_password));

      // Select first membership by default if none selected or saved tenant no longer matches
      if (data.memberships && data.memberships.length > 0) {
        const savedTenantId = localStorage.getItem("servemyfood_tenant_id");
        const found =
          data.memberships.find((m) => m.tenant_id === savedTenantId) || data.memberships[0];
        setActiveTenant(found);
        setActiveTenantId(found.tenant_id);

        // If the initial /auth/me/ ran without X-Tenant-ID (e.g. fresh login after logout)
        // or with a different tenant header, re-fetch /auth/me/ with the active tenant header
        // so server-authoritative active_role & permissions are loaded immediately.
        const missingPerms = !data.permissions || data.permissions.length === 0;
        if (missingPerms || savedTenantId !== found.tenant_id) {
          try {
            const scopedRes = await apiClient.get<{
              user: UserProfile & { must_change_password?: boolean };
              memberships: TenantMembership[];
              active_role?: string;
              permissions?: string[];
              must_change_password?: boolean;
            }>("/auth/me/", {
              headers: { "X-Tenant-ID": found.tenant_id },
            });
            data = scopedRes.data;
          } catch {
            // Fall back to membership role/permissions if scoped re-fetch fails
          }
        }

        setActiveRole(data.active_role || found.role || null);
        setPermissions(
          data.permissions && data.permissions.length > 0
            ? data.permissions
            : found.permissions || []
        );
      } else {
        setActiveRole(data.active_role || null);
        setPermissions(data.permissions || []);
      }
      return data;
    } catch {
      setUser(null);
      setMemberships([]);
      setActiveTenant(null);
      setActiveRole(null);
      setBranches([]);
      setActiveBranchId(null);
      setPermissions([]);
      setActiveTenantId(null);
      return null;
    }
  }, []);

  // Initial silent authentication via refresh cookie (web) or Keystore refresh token (native)
  useEffect(() => {
    let active = true;
    const initAuth = async () => {
      if (isNativeApp()) {
        await repairSecureStorageIfNeeded();
        const storedRefresh = await nativeTokenStorage.getRefreshToken();
        if (!storedRefresh) {
          if (active) setIsLoading(false);
          return;
        }
        try {
          const access = getAccessToken() || (await refreshAccessToken());
          if (!active) return;
          if (access) {
            await fetchProfile();
          } else {
            setAccessToken(null);
          }
        } catch {
          if (!active) return;
          setAccessToken(null);
        } finally {
          if (active) setIsLoading(false);
        }
        return;
      }

      const hasSession = localStorage.getItem("servemyfood_has_session");
      if (!hasSession) {
        if (active) setIsLoading(false);
        return;
      }

      try {
        const access = getAccessToken() || (await refreshAccessToken());
        if (!active) return;
        if (access) {
          await fetchProfile();
        } else {
          setAccessToken(null);
          localStorage.removeItem("servemyfood_has_session");
        }
      } catch {
        if (!active) return;
        // Not logged in or expired refresh token
        setAccessToken(null);
        localStorage.removeItem("servemyfood_has_session");
      } finally {
        if (active) setIsLoading(false);
      }
    };

    initAuth();
    return () => {
      active = false;
    };
  }, [fetchProfile]);

  const login = async (email: string, password: string, turnstileToken?: string) => {
    setIsLoading(true);
    try {
      let loginUser: { must_change_password?: boolean } | undefined;
      if (isNativeApp()) {
        const [deviceId, appInfo] = await Promise.all([
          getOrCreateDeviceId(),
          getInstalledAppVersion(),
        ]);
        const res = await apiClient.post<{
          access: string;
          refresh: string;
          user?: { must_change_password?: boolean };
        }>(
          "/auth/native/login/",
          {
            email,
            password,
            device_id: deviceId,
            app_version: appInfo.name,
            device_name: "Android Staff",
          },
          { headers: { "X-Client": "android-staff" } }
        );
        if (!res.data?.access || !res.data?.refresh) {
          throw new Error("Invalid login response from server. Please check your connection.");
        }
        await nativeTokenStorage.setRefreshToken(res.data.refresh);
        setAccessToken(res.data.access);
        loginUser = res.data.user;
      } else {
        const res = await apiClient.post<{
          access: string;
          user?: { must_change_password?: boolean };
        }>("/auth/login/", {
          email,
          password,
          ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
        });
        if (!res.data?.access) {
          throw new Error("Invalid login response from server.");
        }
        setAccessToken(res.data.access);
        localStorage.setItem("servemyfood_has_session", "true");
        loginUser = res.data.user;
      }
      const profile = await fetchProfile();
      if (!profile) {
        throw new Error("Could not load your account profile. Please try again.");
      }
      const needsChange = Boolean(
        profile?.must_change_password ??
        profile?.user?.must_change_password ??
        loginUser?.must_change_password
      );
      const isPlatformAdmin = Boolean(
        profile?.user?.is_platform_admin ??
        (profile as unknown as { is_platform_admin?: boolean })?.is_platform_admin
      );
      const role =
        profile?.active_role ??
        (profile?.memberships && profile.memberships.length > 0
          ? profile.memberships[0].role
          : null);
      return { mustChangePassword: needsChange, isPlatformAdmin, role };
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      if (isNativeApp()) {
        const [refresh, deviceId] = await Promise.all([
          nativeTokenStorage.getRefreshToken(),
          getOrCreateDeviceId(),
        ]);
        await apiClient.post("/auth/native/logout/", {
          refresh: refresh || "",
          device_id: deviceId,
        });
        await nativeTokenStorage.clearRefreshToken();
      } else {
        await apiClient.post("/auth/logout/");
      }
    } catch {
      if (isNativeApp()) {
        await nativeTokenStorage.clearRefreshToken();
      }
    } finally {
      setAccessToken(null);
      setUser(null);
      setMemberships([]);
      setActiveTenant(null);
      setActiveRole(null);
      setBranches([]);
      setActiveBranchId(null);
      setPermissions([]);
      setActiveTenantId(null);
      localStorage.removeItem("servemyfood_tenant_id");
      localStorage.removeItem("servemyfood_has_session");
      setIsLoading(false);
    }
  };

  const changePassword = async (oldPassword: string, newPassword: string) => {
    const res = await apiClient.post<{ access: string }>("/auth/change-password/", {
      old_password: oldPassword,
      new_password: newPassword,
    });
    setAccessToken(res.data.access);
    setMustChangePassword(false);
    await fetchProfile();
  };

  const refreshBranches = useCallback(async () => {
    if (!activeTenant?.tenant_id || user?.is_platform_admin) {
      setBranches([]);
      setActiveBranchId(null);
      return;
    }
    try {
      const res = await apiClient.get<{ results?: BranchSummary[] } | BranchSummary[]>(
        "/branches/",
        { headers: { "X-Tenant-ID": activeTenant.tenant_id } }
      );
      const raw = res.data;
      const list: BranchSummary[] = Array.isArray(raw) ? raw : raw?.results || [];
      setBranches(list);
      const storageKey = `servemyfood_branch_id:${activeTenant.tenant_id}`;
      const savedId = localStorage.getItem(storageKey);
      const matched = list.find((b) => b.id === savedId && b.is_active);
      const fallback = list.find((b) => b.is_active) || list[0] || null;
      const chosen = matched || fallback;
      setActiveBranchId(chosen ? chosen.id : activeTenant.branch_ids?.[0] || null);
      if (chosen) {
        localStorage.setItem(storageKey, chosen.id);
      }
    } catch {
      const fallbackId = activeTenant.branch_ids?.[0] || null;
      setBranches([]);
      setActiveBranchId(fallbackId);
    }
  }, [activeTenant, user?.is_platform_admin]);

  useEffect(() => {
    void refreshBranches();
  }, [refreshBranches]);

  const selectTenant = (tenantId: string) => {
    const target = memberships.find((m) => m.tenant_id === tenantId);
    if (target) {
      setActiveTenant(target);
      setActiveTenantId(target.tenant_id);
      localStorage.setItem("servemyfood_tenant_id", target.tenant_id);
    }
  };

  const selectBranch = useCallback(
    (branchId: string) => {
      setActiveBranchId(branchId);
      if (activeTenant?.tenant_id) {
        localStorage.setItem(`servemyfood_branch_id:${activeTenant.tenant_id}`, branchId);
      }
    },
    [activeTenant]
  );

  const activeBranch = branches.find((b) => b.id === activeBranchId) || null;

  const can = useCallback(
    (permission: string) => {
      if (user?.is_platform_admin) return true;
      return permissions.includes(permission);
    },
    [user, permissions]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        memberships,
        activeTenant,
        activeRole,
        branches,
        activeBranch,
        activeBranchId,
        permissions,
        mustChangePassword,
        isLoading,
        login,
        logout,
        changePassword,
        selectTenant,
        selectBranch,
        refreshBranches,
        can,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export const useOptionalAuth = (): AuthContextType | undefined => {
  return useContext(AuthContext);
};

export const useCan = (permission: string): boolean => {
  const { can } = useAuth();
  return can(permission);
};

export const Can: React.FC<{
  permission: string;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}> = ({ permission, fallback = null, children }) => {
  const allowed = useCan(permission);
  return allowed ? <>{children}</> : <>{fallback}</>;
};
