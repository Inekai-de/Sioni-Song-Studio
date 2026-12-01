#pragma once
#include "llama.h"
#include <stdexcept>
#include <string>
#include <vector>

static std::vector<llama_token> tokenize(const llama_vocab *vocab, const std::string &text, bool special=false) {
    int n=llama_tokenize(vocab,text.data(),(int)text.size(),nullptr,0,false,special);
    if(n>=0)return {};
    std::vector<llama_token> result((size_t)-n);
    n=llama_tokenize(vocab,text.data(),(int)text.size(),result.data(),(int)result.size(),false,special);
    if(n<0)throw std::runtime_error("Tokenization failed");
    result.resize((size_t)n);return result;
}
static void append(std::vector<llama_token>&target,const std::vector<llama_token>&part) { target.insert(target.end(),part.begin(),part.end()); }
static void bound(std::vector<llama_token>&tokens,size_t max) {
    if(tokens.size()<=max)return;
    const size_t tail=max/3;
    std::vector<llama_token> result(tokens.begin(),tokens.begin()+max-tail);
    result.insert(result.end(),tokens.end()-tail,tokens.end());tokens=std::move(result);
}
static std::string piece(const llama_vocab*vocab,llama_token token) {
    std::vector<char> bytes(64);int n=llama_token_to_piece(vocab,token,bytes.data(),(int)bytes.size(),0,false);
    if(n<0){bytes.resize((size_t)-n);n=llama_token_to_piece(vocab,token,bytes.data(),(int)bytes.size(),0,false);}
    if(n<0)throw std::runtime_error("Token decode failed");return std::string(bytes.data(),(size_t)n);
}
