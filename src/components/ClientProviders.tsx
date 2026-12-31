"use client";

import { Toaster } from "react-hot-toast";
import { AuthProvider } from "@/context/AuthContext";

export function ClientProviders({ children }: { children: React.ReactNode }) {
    return (
        <AuthProvider>
            <Toaster position="top-center" reverseOrder={false} />
            {children}
        </AuthProvider>
    );
}
