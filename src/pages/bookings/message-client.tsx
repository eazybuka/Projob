import {useState, useRef, useEffect, type JSX} from 'react';
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Paperclip, Send, Mic, Reply, X, Square, Play, Pause } from "lucide-react";
import {toast} from "sonner";

// Type definitions
interface FileObject {
    name: string;
    type: string;
    url: string;
    size?: number;
    isVoiceNote?: boolean;
    duration?: number;
}

interface Message {
    id: number;
    text: string;
    sender: 'client' | 'user';
    timestamp: Date;
    files?: FileObject[];
    replyTo?: Message;
}

function MessageClientPage(): JSX.Element {
    const [messages, setMessages] = useState<Message[]>([
        {
            id: 1,
            text: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Suspendisse rhoncus lacus, adipiscing viverra turpis vitae velit. Bibendum maecenas elit interdum enim amet ut ullamcorper potenti. Vitae nisl purus in bibendum.",
            sender: "client",
            timestamp: new Date(Date.now() - 1000 * 60 * 30) // 30 minutes ago
        },
        {
            id: 2,
            text: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Suspendisse rhoncus lacus, adipiscing viverra turpis vitae velit. Bibendum maecenas elit interdum enim amet ut ullamcorper potenti. Vitae nisl purus in bibendum.",
            sender: "user",
            timestamp: new Date(Date.now() - 1000 * 60 * 25), // 25 minutes ago
            files: [
                {
                    name: "example.jpg",
                    type: "image/jpeg",
                    url: "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=300&h=200&fit=crop"
                }
            ]
        },
        {
            id: 3,
            text: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Suspendisse rhoncus lacus, adipiscing viverra turpis vitae velit. Bibendum maecenas elit interdum enim amet ut ullamcorper potenti. Vitae nisl purus in bibendum.",
            sender: "user",
            timestamp: new Date(Date.now() - 1000 * 60 * 20) // 20 minutes ago
        },
        {
            id: 4,
            text: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Suspendisse rhoncus lacus, adipiscing viverra turpis vitae velit. Bibendum maecenas elit interdum enim amet ut ullamcorper potenti. Vitae nisl purus in bibendum.",
            sender: "client",
            timestamp: new Date(Date.now() - 1000 * 60 * 15) // 15 minutes ago
        }
    ]);

    const [newMessage, setNewMessage] = useState<string>('');
    const [uploadedFiles, setUploadedFiles] = useState<FileObject[]>([]);
    const [replyingTo, setReplyingTo] = useState<Message | null>(null);
    const [isRecording, setIsRecording] = useState<boolean>(false);
    const [recordingTime, setRecordingTime] = useState<number>(0);
    const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
    const [isPlayingPreview, setIsPlayingPreview] = useState<boolean>(false);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioStreamRef = useRef<MediaStream | null>(null);
    const recordingIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

    const scrollToBottom = (): void => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleSendMessage = (): void => {
        if (newMessage.trim() || uploadedFiles.length > 0 || audioBlob) {
            const files: FileObject[] = [...uploadedFiles];

            if (audioBlob) {
                files.push({
                    name: `voice-note-${Date.now()}.webm`,
                    type: 'audio/webm',
                    size: audioBlob.size,
                    url: URL.createObjectURL(audioBlob),
                    isVoiceNote: true,
                    duration: recordingTime
                });
            }

            const message: Message = {
                id: messages.length + 1,
                text: newMessage,
                sender: "user",
                timestamp: new Date(),
                files: files.length > 0 ? files : undefined,
                replyTo: replyingTo || undefined
            };

            setMessages([...messages, message]);
            setNewMessage('');
            setUploadedFiles([]);
            setReplyingTo(null);
            setAudioBlob(null);
            setRecordingTime(0);
        }
    };

    const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>): void => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSendMessage();
        }
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>): void => {
        if (!e.target.files) return;

        const files = Array.from(e.target.files);
        const fileObjects: FileObject[] = files.map(file => ({
            name: file.name,
            size: file.size,
            type: file.type,
            url: URL.createObjectURL(file)
        }));
        setUploadedFiles([...uploadedFiles, ...fileObjects]);
    };

    const removeFile = (index: number): void => {
        setUploadedFiles(uploadedFiles.filter((_, i) => i !== index));
    };

    const handleReply = (message: Message): void => {
        setReplyingTo(message);
    };

    const cancelReply = (): void => {
        setReplyingTo(null);
    };

    const isImage = (file: FileObject)=> {
        return file.type && file.type.startsWith('image/')  as boolean   ;
    };

    const isAudio = (file: FileObject) => {
        return file.type && file.type.startsWith('audio/') as boolean  ;
    };

    const startRecording = async (): Promise<void> => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioStreamRef.current = stream;

            const mediaRecorder = new MediaRecorder(stream, {
                mimeType: 'audio/webm;codecs=opus'
            });
            mediaRecorderRef.current = mediaRecorder;

            const chunks: Blob[] = [];
            mediaRecorder.ondataavailable = (event: BlobEvent) => {
                if (event.data.size > 0) {
                    chunks.push(event.data);
                }
            };

            mediaRecorder.onstop = () => {
                const blob = new Blob(chunks, { type: 'audio/webm;codecs=opus' });
                setAudioBlob(blob);

                if (audioStreamRef.current) {
                    audioStreamRef.current.getTracks().forEach(track => track.stop());
                }
            };

            mediaRecorder.start();
            setIsRecording(true);
            setRecordingTime(0);

            recordingIntervalRef.current = setInterval(() => {
                setRecordingTime(prev => prev + 1);
            }, 1000);

        } catch (error:any) {
            toast.error('Error starting recording:', error);
            alert('Could not start recording. Please check microphone permissions.');
        }
    };

    const stopRecording = (): void => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop();
            setIsRecording(false);

            if (recordingIntervalRef.current) {
                clearInterval(recordingIntervalRef.current);
            }
        }
    };

    const cancelRecording = (): void => {
        if (isRecording) {
            stopRecording();
        }
        setAudioBlob(null);
        setRecordingTime(0);
        setIsPlayingPreview(false);
    };

    const togglePreviewPlayback = (): void => {
        if (!audioBlob) return;

        if (isPlayingPreview) {
            audioPreviewRef.current?.pause();
            setIsPlayingPreview(false);
        } else {
            if (!audioPreviewRef.current) {
                audioPreviewRef.current = new Audio(URL.createObjectURL(audioBlob));
                audioPreviewRef.current.onended = () => setIsPlayingPreview(false);
            }
            audioPreviewRef.current.play();
            setIsPlayingPreview(true);
        }
    };

    const formatTime = (seconds: number): string => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (recordingIntervalRef.current) {
                clearInterval(recordingIntervalRef.current);
            }
            if (audioStreamRef.current) {
                audioStreamRef.current.getTracks().forEach(track => track.stop());
            }
            if (audioPreviewRef.current) {
                audioPreviewRef.current.pause();
            }
        };
    }, []);

    return (
        <div className="h-screen flex flex-col bg-gray-50">
            {/* Header */}
            <div className="bg-white p-6 border-b border-gray-200">
                <div className={'flex justify-between items-start'}>
                    <div className={'flex gap-3 items-start'}>
                        <div className={'overflow-hidden'}>
                            <img src={'https://placehold.co/40x40/8B5CF6/white?text=JD'} alt={'img'} className="rounded-full"/>
                        </div>
                        <div className={'flex flex-col gap-2 items-start'}>
                            <h1 className={'text-2xl font-semibold text-gray-900'}>John Doe</h1>
                            <h2 className={'text-sm text-gray-600'}>Consultation Name</h2>
                        </div>
                    </div>

                    <Card className="border-gray-200 hidden lg:block">
                        <CardContent >
                            <div className={'flex flex-col items-start gap-2'}>
                                <p className={'text-sm font-medium text-green-600'}>Online</p>
                                <p className={'text-sm text-gray-600'}>1 hour</p>
                                <p className={'text-sm text-gray-600'}>7:00PM | 02/08/2025</p>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Chat Messages Area */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-hide">
                {messages.map((message) => (
                    <div
                        key={message.id}
                        className={`flex mb-20 ${message.sender === 'user' ? 'justify-end' : 'justify-start'} group`}
                    >
                        <div className={`max-w-md ${message.sender === 'user' ? 'order-2' : 'order-1'} relative`}>
                            {/* Reply Button */}
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleReply(message)}
                                className={`absolute -top-2 ${
                                    message.sender === 'user' ? '-left-10' : '-right-10'
                                } opacity-0 group-hover:opacity-100 transition-opacity bg-white shadow-md hover:bg-gray-50 w-8 h-8 p-0`}
                            >
                                <Reply className="w-4 h-4 text-gray-500" />
                            </Button>

                            <Card className={`${
                                message.sender === 'user'
                                    ? 'bg-[#CCAB46] text-white border-[#FFEA99] '
                                    : 'bg-white border-gray-200 mb-10'
                            }`}>
                                <CardContent className="p-4 text-start">
                                    {/* Reply Preview */}
                                    {message.replyTo && (
                                        <div className={`mb-3 p-2 rounded border-l-2 ${
                                            message.sender === 'user'
                                                ? 'bg-blue-400 border-[#FFEA99]'
                                                : 'bg-gray-100 border-gray-300'
                                        }`}>
                                            <p className={`text-xs font-medium ${
                                                message.sender === 'user' ? 'text-blue-100' : 'text-gray-600'
                                            }`}>
                                                Replying to {message.replyTo.sender === 'user' ? 'You' : 'John Doe'}
                                            </p>
                                            <p className={`text-xs truncate ${
                                                message.sender === 'user' ? 'text-blue-100' : 'text-gray-500'
                                            }`}>
                                                {message.replyTo.text.length > 50
                                                    ? message.replyTo.text.substring(0, 50) + '...'
                                                    : message.replyTo.text}
                                            </p>
                                        </div>
                                    )}

                                    <p className={`text-sm leading-relaxed ${
                                        message.sender === 'user' ? 'text-white' : 'text-gray-800'
                                    }`}>
                                        {message.text}
                                    </p>

                                    {message.files && message.files.length > 0 && (
                                        <div className="mt-3 space-y-2">
                                            {message.files.map((file, index) => (
                                                <div key={index}>
                                                    {isImage(file) ? (
                                                        <div className="relative">
                                                            <img
                                                                src={file.url}
                                                                alt={file.name}
                                                                className="max-w-full h-auto rounded-lg shadow-sm cursor-pointer hover:opacity-90 transition-opacity"
                                                                style={{ maxHeight: '200px', objectFit: 'cover' }}
                                                                onClick={() => window.open(file.url, '_blank')}
                                                            />
                                                            <p className={`text-xs mt-1 ${
                                                                message.sender === 'user' ? 'text-blue-100' : 'text-gray-600'
                                                            }`}>
                                                                {file.name}
                                                            </p>
                                                        </div>
                                                    ) : isAudio(file) ? (
                                                        <div className={`p-3 rounded-lg border ${
                                                            message.sender === 'user'
                                                                ? 'bg-[#FFEA99] border-[#FFEA99]'
                                                                : 'bg-gray-100 border-gray-200'
                                                        }`}>
                                                            <div className="flex items-center gap-3">
                                                                <div className="flex items-center gap-2">
                                                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                                                                        message.sender === 'user' ? 'bg-blue-500' : 'bg-gray-500'
                                                                    }`}>
                                                                        <Mic className="w-4 h-4 text-white" />
                                                                    </div>
                                                                    <div>
                                                                        <p className="text-sm font-medium">
                                                                            {file.isVoiceNote ? 'Voice message' : file.name}
                                                                        </p>
                                                                        <p className="text-xs opacity-75">
                                                                            {file.duration ? formatTime(file.duration) : '0:00'}
                                                                        </p>
                                                                    </div>
                                                                </div>
                                                                <audio controls className="flex-1 max-w-48">
                                                                    <source src={file.url} type={file.type} />
                                                                    Your browser does not support audio playback.
                                                                </audio>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className={`p-3 rounded-lg border ${
                                                            message.sender === 'user'
                                                                ? 'bg-[#FFEA99] border-[#FFEA99]'
                                                                : 'bg-gray-100 border-gray-200'
                                                        }`}>
                                                            <div className="flex items-center gap-2">
                                                                <Paperclip className="w-4 h-4" />
                                                                <div>
                                                                    <p className="text-sm font-medium">{file.name}</p>
                                                                    <p className="text-xs opacity-75">
                                                                        {file.size ? (file.size / 1024).toFixed(1) + ' KB' : '0 KB'}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                            <p className={`text-xs text-gray-500 mt-1 ${
                                message.sender === 'user' ? 'text-right' : 'text-left'
                            }`}>
                                {message.timestamp.toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit'
                                })}
                            </p>
                        </div>
                    </div>
                ))}
                <div ref={messagesEndRef} />
            </div>

            {/* Reply Preview */}
            {replyingTo && (
                <div className="absolute bottom-20 left-0 right-0 px-6 py-3 bg-blue-50 border-t border-blue-200 z-20 shadow-lg">
                    <div className="flex items-start gap-3">
                        <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                                <Reply className="w-4 h-4 text-blue-500" />
                                <span className="text-sm font-medium text-blue-700">
                                    Replying to {replyingTo.sender === 'user' ? 'yourself' : 'John Doe'}
                                </span>
                            </div>
                            <p className="text-sm text-blue-600 bg-white rounded p-2 border border-blue-200">
                                {replyingTo.text.length > 100
                                    ? replyingTo.text.substring(0, 100) + '...'
                                    : replyingTo.text}
                            </p>
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={cancelReply}
                            className="text-blue-500 hover:text-blue-700 hover:bg-blue-100 p-1"
                        >
                            <X className="w-4 h-4" />
                        </Button>
                    </div>
                </div>
            )}

            {/* Voice Recording Preview */}
            {(isRecording || audioBlob) && (
                <div className={`absolute ${replyingTo ? (uploadedFiles.length > 0 ? 'bottom-44' : 'bottom-32') : (uploadedFiles.length > 0 ? 'bottom-32' : 'bottom-20')} left-0 right-0 px-6 py-3 bg-red-50 border-t border-red-200 z-20 shadow-lg`}>
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                            isRecording ? 'bg-red-500 animate-pulse' : 'bg-gray-500'
                        }`}>
                            <Mic className="w-5 h-5 text-white" />
                        </div>
                        <div className="flex-1">
                            {isRecording ? (
                                <div>
                                    <p className="text-sm font-medium text-red-700">Recording...</p>
                                    <p className="text-xs text-red-600">{formatTime(recordingTime)}</p>
                                </div>
                            ) : audioBlob ? (
                                <div>
                                    <p className="text-sm font-medium text-gray-700">Voice message ready</p>
                                    <p className="text-xs text-gray-600">{formatTime(recordingTime)}</p>
                                </div>
                            ) : null}
                        </div>

                        {isRecording ? (
                            <Button
                                onClick={stopRecording}
                                className="bg-red-500 hover:bg-red-600 text-white px-4"
                            >
                                <Square className="w-4 h-4 mr-1" />
                                Stop
                            </Button>
                        ) : audioBlob ? (
                            <div className="flex gap-2">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={togglePreviewPlayback}
                                    className="text-gray-600 hover:text-gray-800"
                                >
                                    {isPlayingPreview ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={cancelRecording}
                                    className="text-red-500 hover:text-red-700"
                                >
                                    <X className="w-4 h-4" />
                                </Button>
                            </div>
                        ) : null}
                    </div>
                </div>
            )}
            {uploadedFiles.length > 0 && (
                <div className={`absolute ${replyingTo ? 'bottom-32' : 'bottom-20'} left-0 right-0 px-6 py-3 bg-gray-50 border-t border-gray-200 z-20 shadow-lg`}>
                    <div className="flex flex-wrap gap-3">
                        {uploadedFiles.map((file, index) => (
                            <div key={index} className="relative bg-white rounded-lg p-2 border border-gray-200 shadow-sm">
                                {isImage(file) ? (
                                    <div className="relative">
                                        <img
                                            src={file.url}
                                            alt={file.name}
                                            className="w-16 h-16 object-cover rounded"
                                        />
                                        <button
                                            onClick={() => removeFile(index)}
                                            className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs hover:bg-red-600"
                                        >
                                            ×
                                        </button>
                                        <p className="text-xs text-gray-600 mt-1 max-w-16 truncate">{file.name}</p>
                                    </div>
                                ) : isAudio(file) ? (
                                    <div className="flex items-center gap-2 bg-blue-50 rounded p-2">
                                        <Mic className="w-4 h-4 text-blue-500" />
                                        <span className="text-sm text-blue-700">Voice message</span>
                                        <button
                                            onClick={() => removeFile(index)}
                                            className="text-blue-500 hover:text-red-500 ml-1"
                                        >
                                            ×
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2">
                                        <Paperclip className="w-4 h-4 text-gray-500" />
                                        <span className="text-sm text-gray-700 max-w-32 truncate">{file.name}</span>
                                        <button
                                            onClick={() => removeFile(index)}
                                            className="text-gray-500 hover:text-red-500 ml-1"
                                        >
                                            ×
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Message Input Area */}
            <div className="p-4 border-t border-gray-200 absolute bottom-0 left-0 right-0 bg-gray-50 backdrop-blur supports-[backdrop-filter]:border-gray-50  z-10">
                <div className="flex items-end gap-3 lg:justify-center justify-between">
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        multiple
                        className="hidden"
                        accept="image/*,.pdf,.doc,.docx,.txt"
                    />

                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-gray-500 hover:text-gray-700 hover:bg-gray-100"
                    >
                        <Paperclip className="w-5 h-5" />
                    </Button>

                    <div className="flex-1  max-w-[90%]">
                        <Input
                            value={newMessage}
                            onChange={(e) => setNewMessage(e.target.value)}
                            onKeyPress={handleKeyPress}
                            placeholder="Type your message here..."
                            className="min-h-[44px] resize-none border-gray-300 focus:border-blue-500 focus:ring-blue-500"
                            rightIcon={<div className={'flex items-center gap-3 bg-gray-50'}>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={isRecording ? stopRecording : startRecording}
                                    disabled={audioBlob !== null}
                                    className={`${
                                        isRecording
                                            ? 'text-red-500 hover:text-red-700 hover:bg-red-50 bg-red-50'
                                            : audioBlob
                                                ? 'text-gray-300 cursor-not-allowed'
                                                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                                    }`}
                                >
                                    {isRecording ? <Square className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                                </Button>

                                <Button
                                    onClick={handleSendMessage}
                                    disabled={!newMessage.trim() && uploadedFiles.length === 0 && !audioBlob}
                                    className="bg-blue-500 hover:bg-blue-600 text-white px-6"
                                >
                                    <Send className="w-4 h-4" />
                                </Button>
                            </div>}
                        />
                    </div>


                </div>
            </div>
        </div>
    );
}

export default MessageClientPage;