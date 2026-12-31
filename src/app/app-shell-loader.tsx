"use client";

import dynamic from "next/dynamic";

// Keeps the dashboard and its chart library out of the sign-in page's JavaScript.
export const AppShell = dynamic(() => import("./app-shell").then((module) => module.AppShell));
