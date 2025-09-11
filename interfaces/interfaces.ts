import  {type ReactNode} from "react";
import * as React from "react";

export interface HeaderProps {
    Title: string;
    Buttons?: ReactNode | ReactNode[];
}

export interface InputProps extends React.ComponentProps<"input"> {
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
    icon?: React.ReactNode;
}