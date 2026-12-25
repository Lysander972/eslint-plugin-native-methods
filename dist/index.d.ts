type AstNode = {
    readonly type: string;
    readonly [key: string]: unknown;
};
type RuleContext = {
    readonly options?: readonly unknown[];
    report(descriptor: {
        readonly node: AstNode;
        readonly message: string;
    }): void;
};
declare const noNativeMethods: {
    meta: {
        type: string;
        docs: {
            description: string;
        };
        schema: {
            type: string;
            properties: {
                allow: {
                    type: string;
                    items: {
                        type: string;
                    };
                };
            };
            additionalProperties: boolean;
        }[];
        messages: {
            nativeMethod: string;
        };
    };
    create(context: RuleContext): {
        ImportDeclaration(node: AstNode): void;
        VariableDeclarator(node: AstNode): void;
        MemberExpression(node: AstNode): void;
        Identifier(node: AstNode): void;
    };
};
declare const plugin: {
    rules: {
        'no-native-methods': {
            meta: {
                type: string;
                docs: {
                    description: string;
                };
                schema: {
                    type: string;
                    properties: {
                        allow: {
                            type: string;
                            items: {
                                type: string;
                            };
                        };
                    };
                    additionalProperties: boolean;
                }[];
                messages: {
                    nativeMethod: string;
                };
            };
            create(context: RuleContext): {
                ImportDeclaration(node: AstNode): void;
                VariableDeclarator(node: AstNode): void;
                MemberExpression(node: AstNode): void;
                Identifier(node: AstNode): void;
            };
        };
    };
    configs: {
        recommended: {
            plugins: {
                'native-methods': {
                    rules: {
                        'no-native-methods': {
                            meta: {
                                type: string;
                                docs: {
                                    description: string;
                                };
                                schema: {
                                    type: string;
                                    properties: {
                                        allow: {
                                            type: string;
                                            items: {
                                                type: string;
                                            };
                                        };
                                    };
                                    additionalProperties: boolean;
                                }[];
                                messages: {
                                    nativeMethod: string;
                                };
                            };
                            create(context: RuleContext): {
                                ImportDeclaration(node: AstNode): void;
                                VariableDeclarator(node: AstNode): void;
                                MemberExpression(node: AstNode): void;
                                Identifier(node: AstNode): void;
                            };
                        };
                    };
                };
            };
            rules: {
                'native-methods/no-native-methods': string;
            };
        };
    };
};
export { noNativeMethods };
export default plugin;
