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


export interface dataProps {
    id: number,
    buyerName: string,
    amount: number,
    quantity: number,
    dateTime: string,
    status: string
}


export interface ServicesProps {
    id: number,
    image: string;
    clientName: string;
    serviceName: string;
    date: string;
    time: string;
    status: string
}


export interface ConsultationProps {
    id: number,
    image: string;
    clientName: string;
    consultationName: string;
    mode:string;
    date: string;
    time: string;
    status: string
}


export interface CourseProps {
    id: number,
    image: string;
    clientName: string;
    courseName: string;
    status:string;
    date: string;
    time: string;
}


export interface WalletProps {
    id: number,
    description: string;
    price: string;
    date: string;
}
