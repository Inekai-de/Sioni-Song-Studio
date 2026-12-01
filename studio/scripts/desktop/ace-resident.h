#pragma once
// The studio owns the synthesis engine. Short-lived legacy transports share it, including
// when the host reopens its connection after naming a track. Both ports are loopback-only.
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <tlhelp32.h>
#include <filesystem>
#include <fstream>
#include <string>
#include <thread>

namespace sioni_ace {
static std::filesystem::path binding_path() {
    DWORD parent = 0;
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if(snapshot == INVALID_HANDLE_VALUE) return {};
    PROCESSENTRY32W entry{sizeof(entry)};
    for(BOOL ok=Process32FirstW(snapshot,&entry); ok; ok=Process32NextW(snapshot,&entry)) {
        if(entry.th32ProcessID==GetCurrentProcessId()){parent=entry.th32ParentProcessID;break;}
    }
    CloseHandle(snapshot);
    HANDLE owner=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,parent);
    if(!owner) return {};
    FILETIME born{}, end{}, kernel{}, user{};
    bool ok=GetProcessTimes(owner,&born,&end,&kernel,&user);
    CloseHandle(owner);
    if(!ok)return {};
    uint64_t stamp=(uint64_t(born.dwHighDateTime)<<32)|born.dwLowDateTime;
    return std::filesystem::temp_directory_path() / (L"sioni-ace-"+std::to_wstring(parent)+L"-"+std::to_wstring(stamp)+L".link");
}
static void forward(SOCKET client, unsigned short target) {
    SOCKET engine=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);
    sockaddr_in peer{};peer.sin_family=AF_INET;peer.sin_addr.s_addr=htonl(INADDR_LOOPBACK);peer.sin_port=htons(target);
    if(engine==INVALID_SOCKET||connect(engine,(sockaddr*)&peer,sizeof(peer))==SOCKET_ERROR){if(engine!=INVALID_SOCKET)closesocket(engine);closesocket(client);return;}
    bool reading[2]={true,true};SOCKET pair[2]={client,engine};char data[32768];
    while(reading[0]||reading[1]){
        fd_set ready;FD_ZERO(&ready);for(int i=0;i<2;++i)if(reading[i])FD_SET(pair[i],&ready);
        if(select(0,&ready,nullptr,nullptr,nullptr)<=0)break;
        for(int i=0;i<2;++i)if(reading[i]&&FD_ISSET(pair[i],&ready)){
            int received=recv(pair[i],data,sizeof(data),0);
            if(received<=0){reading[i]=false;shutdown(pair[1-i],SD_SEND);continue;}
            for(int offset=0;offset<received;){int written=send(pair[1-i],data+offset,received-offset,0);if(written<=0){reading[0]=reading[1]=false;break;}offset+=written;}
        }
    }
    closesocket(client);closesocket(engine);
}
static unsigned short target(const std::filesystem::path &binding,const char *models,bool cpu) {
    std::ifstream f(binding);std::string directory;unsigned synth=0,language=0;
    if(!std::getline(f,directory)||!(f>>synth>>language)||!synth||synth>65535||!language||language>65535)return 0;
    std::error_code err;
    if(!std::filesystem::equivalent(std::filesystem::u8path(directory),std::filesystem::u8path(models),err)||err)return 0;
    return static_cast<unsigned short>(cpu?language:synth);
}
// Returns -1 when the normal engine is needed (including initial setup).
static int serve(const char *host,int port,const char *models,bool cpu) {
    if(!host||strcmp(host,"127.0.0.1")||port<1||port>65535||!models)return -1;
    const auto binding=binding_path();if(binding.empty()||!target(binding,models,cpu))return -1;
    WSADATA wsa;if(WSAStartup(MAKEWORD(2,2),&wsa))return 1;
    SOCKET listener=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);
    sockaddr_in endpoint{};endpoint.sin_family=AF_INET;endpoint.sin_port=htons(static_cast<unsigned short>(port));endpoint.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
    int exclusive=1;setsockopt(listener,SOL_SOCKET,SO_EXCLUSIVEADDRUSE,(char*)&exclusive,sizeof(exclusive));
    if(listener==INVALID_SOCKET||bind(listener,(sockaddr*)&endpoint,sizeof(endpoint))||listen(listener,SOMAXCONN)){if(listener!=INVALID_SOCKET)closesocket(listener);WSACleanup();return 1;}
    for(;;){SOCKET client=accept(listener,nullptr,nullptr);if(client==INVALID_SOCKET)break;const auto dest=target(binding,models,cpu);if(!dest){closesocket(client);continue;}try{std::thread(forward,client,dest).detach();}catch(...){closesocket(client);}}
    closesocket(listener);WSACleanup();return 0;
}
}
