import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import React, { useState, useRef } from 'react';
import { Upload, File as FileIcon } from 'lucide-react';
import { Button } from "@/components/ui/button.tsx";

function VerifyPage() {
    const [govIdFile, setGovIdFile] = useState<File | null>(null);
    const [proofOfAddressFile, setProofOfAddressFile] = useState<File | null>(null);
    const [passportPhotoFile, setPassportPhotoFile] = useState<File | null>(null);

    const govIdInputRef = useRef<HTMLInputElement>(null);
    const proofOfAddressInputRef = useRef<HTMLInputElement>(null);
    const passportPhotoInputRef = useRef<HTMLInputElement>(null);

    const handleGovIdClick = () => {
        govIdInputRef.current?.click();
    };

    const handleProofOfAddressClick = () => {
        proofOfAddressInputRef.current?.click();
    };

    const handlePassportPhotoClick = () => {
        passportPhotoInputRef.current?.click();
    };

    const handleGovIdChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            setGovIdFile(file);
        }
    };

    const handleProofOfAddressChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            setProofOfAddressFile(file);
        }
    };

    const handlePassportPhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            setPassportPhotoFile(file);
        }
    };

    return (
        <div>
            <h1 className={'text-2xl text-start py-4'}>Identity Verification</h1>

            {/* Government Identity Section */}
            <div>
                <p className={'text-start py-4'}>Government Identity</p>

                <Label className={'mb-3'}>Document type</Label>
                <Select>
                    <SelectTrigger className="lg:w-[280px] w-full">
                        <SelectValue placeholder="---Select document type---"  />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="passport">Passport</SelectItem>
                        <SelectItem value="drivers_license">Driver's License</SelectItem>
                        <SelectItem value="national_id">National ID</SelectItem>
                        <SelectItem value="voter_card">Voter's Card</SelectItem>
                    </SelectContent>
                </Select>

                <div className={'lg:w-[280px] '}>
                    <Label className={'py-3 mt-3'}>ID Number</Label>
                    <Input placeholder={'Input ID Number'} />
                </div>

                {/* Government ID File Upload */}
                <div className="w-full flex flex-col mt-5 lg:w-[280px]">
                    <Label className="block text-sm mb-3 text-start">
                        Upload Document
                    </Label>

                    <div
                        onClick={handleGovIdClick}
                        className="w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                    >
                        {govIdFile ? (
                            <div className="flex items-center gap-2 text-gray-700">
                                <FileIcon className="w-5 h-5" />
                                <span className="text-sm truncate max-w-48">
                                    {govIdFile.name}
                                </span>
                            </div>
                        ) : (
                            <>
                                <Upload className="w-8 h-8 text-gray-400" />
                                <p className="text-sm text-gray-500 text-center">
                                    Click to upload a file
                                </p>
                                <p className="text-xs text-gray-400">
                                    PNG, JPG, PDF up to 10MB
                                </p>
                            </>
                        )}
                    </div>

                    <input
                        ref={govIdInputRef}
                        type="file"
                        onChange={handleGovIdChange}
                        className="hidden"
                        accept="image/*,.pdf"
                    />
                </div>
            </div>

            {/* Proof Of Address Section */}
            <div>
                <p className={'text-start py-4'}>Proof Of Address</p>

                <Label className={'mb-3'}>Document type</Label>
                <Select>
                    <SelectTrigger className="lg:w-[280px]  w-full">
                        <SelectValue placeholder="---Select document type---" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="utility_bill">Utility Bill</SelectItem>
                        <SelectItem value="bank_statement">Bank Statement</SelectItem>
                        <SelectItem value="rental_agreement">Rental Agreement</SelectItem>
                        <SelectItem value="council_tax">Council Tax Bill</SelectItem>
                    </SelectContent>
                </Select>

                {/* Proof of Address File Upload */}
                <div className="w-full flex flex-col mt-5 lg:w-[280px]">
                    <Label className="block text-sm mb-3 text-start">
                        Upload Document
                    </Label>

                    <div
                        onClick={handleProofOfAddressClick}
                        className="w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                    >
                        {proofOfAddressFile ? (
                            <div className="flex items-center gap-2 text-gray-700">
                                <FileIcon className="w-5 h-5" />
                                <span className="text-sm truncate max-w-48">
                                    {proofOfAddressFile.name}
                                </span>
                            </div>
                        ) : (
                            <>
                                <Upload className="w-8 h-8 text-gray-400" />
                                <p className="text-sm text-gray-500 text-center">
                                    Click to upload a file
                                </p>
                                <p className="text-xs text-gray-400">
                                    PNG, JPG, PDF up to 10MB
                                </p>
                            </>
                        )}
                    </div>

                    <input
                        ref={proofOfAddressInputRef}
                        type="file"
                        onChange={handleProofOfAddressChange}
                        className="hidden"
                        accept="image/*,.pdf"
                    />
                </div>
            </div>

            {/* Passport Photograph Section */}
            <div className="w-full flex flex-col mt-5 lg:w-[280px]">
                <Label className="block text-sm mb-3 text-start">
                    Upload Passport Photograph
                </Label>

                <div
                    onClick={handlePassportPhotoClick}
                    className="w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                >
                    {passportPhotoFile ? (
                        <div className="flex items-center gap-2 text-gray-700">
                            <FileIcon className="w-5 h-5" />
                            <span className="text-sm truncate max-w-48">
                                {passportPhotoFile.name}
                            </span>
                        </div>
                    ) : (
                        <>
                            <Upload className="w-8 h-8 text-gray-400" />
                            <p className="text-sm text-gray-500 text-center">
                                Upload Passport Photograph
                            </p>
                            <p className="text-xs text-gray-400">
                                PNG, JPG up to 10MB
                            </p>
                        </>
                    )}
                </div>

                <input
                    ref={passportPhotoInputRef}
                    type="file"
                    onChange={handlePassportPhotoChange}
                    className="hidden"
                    accept="image/*"
                />
            </div>

            {/* Submit Button */}
            <Button className={'bg-[#FFDB58]  py-4 mt-4 lg:w-[280px] flex  '}>
                Submit Documents
            </Button>
        </div>
    )
}

export default VerifyPage;