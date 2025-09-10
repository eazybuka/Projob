import type {ReactNode} from "react";

export interface HeaderProps {
    Title: string;
    Buttons?: ReactNode | ReactNode[];
}