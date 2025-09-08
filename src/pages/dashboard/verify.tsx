import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,

} from "@/components/ui/select"
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";
import  { useState, useRef } from 'react';
import { Upload, File } from 'lucide-react';
import {Button} from "@/components/ui/button.tsx";
function VerifyPage() {


    const [selectedFile, setSelectedFile] = useState(null);
    const fileInputRef = useRef(null);

    const handleBoxClick = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = (event) => {
        const file = event.target.files[0];
        if (file) {
            setSelectedFile(file);
        }
    };
    return (
        <div >
          <h1 className={'text-2xl text-start py-4'}>Identity Verification</h1>

            {/*Government Identity*/}
            <div>
                <p className={' text-start py-4'}>Government Identity</p>
                <Label className={'mb-3'}>Document type</Label>
                <Select>
                    <SelectTrigger className="w-[280px]">
                        <SelectValue placeholder="---Select document type---" />
                    </SelectTrigger>
                    <SelectContent>
                            <SelectItem value="est">Doc 1</SelectItem>
                            <SelectItem value="cst">Doc 2</SelectItem>
                            <SelectItem value="mst">Doc 3</SelectItem>
                            <SelectItem value="pst">Doc 4</SelectItem>

                    </SelectContent>
                </Select>

                <div>
                <Label className={'py-3 mt-3'}>ID Number</Label>
                <Input placeholder={'Input ID Number'}/>

                </div>



                <div className="w-full    flex flex-col mt-5 ">
                    {/* Label */}
                    <Label className="block text-sm mb-3 text-start">
                        Upload Document
                    </Label>

                    {/* Custom File Input Box */}
                    <div
                        onClick={handleBoxClick}
                        className="  w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                    >
                        {selectedFile ? (
                            // Show selected file
                            <div className="flex items-center gap-2 text-gray-700">
                                <File className="w-5 h-5" />
                                <span className="text-sm truncate max-w-48">
              {selectedFile.name}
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
                        ref={fileInputRef}
                        type="file"
                        onChange={handleFileChange}
                        className="hidden"
                        accept="image/*,.pdf"
                    />


                </div>


                <div>
                    <p className={' text-start py-4'}>Proof Of Address</p>

                    <Label className={'mb-3'}>Document type</Label>
                    <Select>
                        <SelectTrigger className="w-[280px]">
                            <SelectValue placeholder="---Select document type---" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="est">Doc 1</SelectItem>
                            <SelectItem value="cst">Doc 2</SelectItem>
                            <SelectItem value="mst">Doc 3</SelectItem>
                            <SelectItem value="pst">Doc 4</SelectItem>

                        </SelectContent>
                    </Select>





                    <div className="w-full    flex flex-col mt-5 ">
                        {/* Label */}
                        <Label className="block text-sm mb-3 text-start">
                            Upload Document
                        </Label>

                        {/* Custom File Input Box */}
                        <div
                            onClick={handleBoxClick}
                            className="  w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                        >
                            {selectedFile ? (
                                // Show selected file
                                <div className="flex items-center gap-2 text-gray-700">
                                    <File className="w-5 h-5" />
                                    <span className="text-sm truncate max-w-48">
              {selectedFile.name}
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
                            ref={fileInputRef}
                            type="file"
                            onChange={handleFileChange}
                            className="hidden"
                            accept="image/*,.pdf"
                        />


                    </div>

                </div>

                <Button className={'bg-[#FFDB58] w-full py-4 mt-4'}>
Submit Documents
                </Button>


                <div className="w-full    flex flex-col mt-5 ">
                    {/* Label */}
                    <Label className="block text-sm mb-3 text-start">
                        Upload Document
                    </Label>

                    {/* Custom File Input Box */}
                    <div
                        onClick={handleBoxClick}
                        className="  w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                    >
                        {selectedFile ? (
                            // Show selected file
                            <div className="flex items-center gap-2 text-gray-700">
                                <File className="w-5 h-5" />
                                <span className="text-sm truncate max-w-48">
              {selectedFile.name}
            </span>
                            </div>
                        ) : (
                            <>
                                <Upload className="w-8 h-8 text-gray-400" />
                                <p className="text-sm text-gray-500 text-center">
                                   Upload Passport Photograph
                                </p>
                                <p className="text-xs text-gray-400">
                                    PNG, JPG, PDF up to 10MB
                                </p>
                            </>
                        )}
                    </div>

                    <input
                        ref={fileInputRef}
                        type="file"
                        onChange={handleFileChange}
                        className="hidden"
                        accept="image/*,.pdf"
                    />


                </div>

            </div>


        </div>
    )
}


export default VerifyPage;